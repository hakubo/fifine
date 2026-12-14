// Orca's runtime socket: the same calls the `orca` CLI makes, without spawning it (~10 ms instead of
// ~0.5 s). Orca writes the socket path and an auth token to orca-runtime.json (0600) and rotates both
// on every start, so the file is re-read after a failed call. Framing: one NDJSON request per
// connection, `{id, authToken, method, params}`; the answer is `{id, ok, result | error}`, possibly
// after `_keepalive` frames. Never log the token.

import { lstatSync, readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';

const META = join(homedir(), 'Library/Application Support/orca/orca-runtime.json');
const MAX_FRAME = 1_000_000;

export class RuntimeError extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.code = code;
  }
}

// The token file is used only when it is a regular file of this user that nobody else can read.
function readMeta() {
  try {
    const st = lstatSync(META);
    if (!st.isFile() || st.uid !== process.getuid() || (st.mode & 0o077) !== 0) return null;
    const j = JSON.parse(readFileSync(META, 'utf8'));
    const endpoint = j.transports?.find((t) => t.kind === 'unix')?.endpoint;
    return typeof j.authToken === 'string' && typeof endpoint === 'string' ? { endpoint, token: j.authToken } : null;
  } catch {
    return null;
  }
}

function send({ endpoint, token }, method, params, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(endpoint);
    let buf = '';
    let done = false;
    const finish = (fn) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.destroy();
      fn();
    };
    const timer = setTimeout(() => finish(() => reject(new Error('timeout'))), timeoutMs);
    socket.setEncoding('utf8');
    socket.on('connect', () => socket.write(JSON.stringify({ id: String(Date.now()), authToken: token, method, params }) + '\n'));
    socket.on('data', (chunk) => {
      buf += chunk;
      if (buf.length > MAX_FRAME) return finish(() => reject(new Error('frame too large')));
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        let frame;
        try {
          frame = JSON.parse(line);
        } catch {
          return finish(() => reject(new Error('bad frame')));
        }
        if (frame._keepalive) continue;
        return finish(() => resolve(frame));
      }
    });
    socket.on('error', (e) => finish(() => reject(e)));
    socket.on('close', () => finish(() => reject(new Error('closed'))));
  });
}

let meta = null;

// The `result` of a call. Throws RuntimeError when Orca refuses it, any other error when Orca
// can't be reached (not running, socket gone).
export async function call(method, params = {}, { timeoutMs = 3000 } = {}) {
  let last;
  for (let attempt = 0; attempt < 2; attempt++) {
    meta ??= readMeta();
    if (!meta) throw new Error('orca runtime file missing');
    try {
      const f = await send(meta, method, params, timeoutMs);
      if (f.ok) return f.result;
      const code = f.error?.code || 'error';
      last = new RuntimeError(code, f.error?.message || '');
      if (attempt === 0 && /auth|unauthor/i.test(code)) {
        meta = null; // Orca restarted: new token
        continue;
      }
      throw last;
    } catch (e) {
      if (e instanceof RuntimeError) throw e;
      meta = null; // Orca restarted: new socket
      last = e;
    }
  }
  throw last;
}

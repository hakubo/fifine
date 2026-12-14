// Orca Agents plugin: every agent Orca runs (Claude, Codex, Gemini, …, chats and terminals) on keys,
// read from Orca's runtime socket (runtime.mjs), or the `orca` CLI when the socket can't be reached. Each "Orca Agent" key is a slot; slots fill in key order
// (row, then column) with the agents that need you first. Tap opens the agent in Orca; hold shows
// its last message on the key. The "Start Ticket" key (ticket-key.mjs) starts an agent on a
// Linear ticket in a new worktree.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gestures } from './lib/gestures.mjs';
import { STATE_DIR } from './lib/paths.mjs';
import { createPlugin } from './lib/streamdock.mjs';
import { agentKey, emptyKey, messageKey, moreKey, svgUrl } from './key-art.mjs';
import { ORCA_BUNDLE, ORCA_CLI, cliResult, focusTarget, orderAgents, parseAgents, parseTerminals, worktreeTarget } from './agents.mjs';
import { RuntimeError, call } from './runtime.mjs';
import { startTicketKey } from './ticket-key.mjs';

const ACTION = 'com.jakubolek.fifine.orca-agents.agent';
const POLL_MS = 1000;
const CLI_POLL_MS = 3000; // while the socket is down, the CLI costs ~0.5 s a call
const MESSAGE_MS = 8000; // how long a long press shows the last message

const p = createPlugin('orca-agents');
const { log, run, open } = p;

// ---- visuals: SVG keys in Agent Deck's Graphite look (key-art.mjs); the art includes the text
const SPIN_STEPS = 8;
let spin = 0; // working glyph rotation step
const EMPTY = svgUrl(emptyKey());

const CAPTION = { attention: 'needs you', working: 'working', idle: 'idle' };
function caption(a) {
  if (a.status !== 'done') return CAPTION[a.status] || 'idle';
  const min = Math.floor((Date.now() - a.updatedAt) / 60_000);
  return min < 1 ? 'done' : min < 60 ? `done ${min}m` : min < 1440 ? `done ${Math.floor(min / 60)}h` : 'done';
}

// ---- "you've seen it": finished or waiting agents opened from the deck go quiet; kept across restarts so a
// restart doesn't light up every agent that finished long ago.
const ACK_FILE = join(STATE_DIR, 'orca-agents-acked.json');
const acked = new Map(); // orcaSessionId -> updatedAt you opened it at
let seeded = false;
try {
  for (const [id, at] of Object.entries(JSON.parse(readFileSync(ACK_FILE, 'utf8')))) acked.set(id, at);
  seeded = true;
} catch {}

function saveAcks(agents) {
  // forget agents Orca no longer lists
  const live = new Set(agents.map((a) => a.id));
  for (const id of acked.keys()) if (!live.has(id)) acked.delete(id);
  try {
    mkdirSync(STATE_DIR, { recursive: true });
    writeFileSync(ACK_FILE, JSON.stringify(Object.fromEntries(acked)));
  } catch (e) {
    log('saving acks failed', e.message);
  }
}

// ---- state
const keys = new Map(); // context -> { device, row, col }
const slotAgent = new Map(); // context -> agent shown there
const showingMessage = new Map(); // context -> { id, until }
let agents = []; // last good answer from Orca, ordered
let raw = [];

function orderedContexts() {
  return [...keys.entries()]
    .sort(([, a], [, b]) => (a.device || '').localeCompare(b.device || '') || a.row - b.row || a.col - b.col)
    .map(([ctx]) => ctx);
}

// Switching pages makes Control Deck announce keys one by one; lay out once the burst is over.
let settling = null;
function settleThenRender() {
  clearTimeout(settling);
  settling = setTimeout(() => {
    settling = null;
    render();
  }, 150);
}

function render() {
  if (settling) return;
  const ctxs = orderedContexts();
  const overflow = agents.length > ctxs.length;
  ctxs.forEach((ctx, i) => {
    let a = null;
    let image;
    if (overflow && i === ctxs.length - 1) {
      const rest = agents.slice(i);
      image = svgUrl(moreKey(rest.length, rest.filter((x) => x.status === 'attention').length));
    } else if (agents[i]) {
      a = agents[i];
      const msg = showingMessage.get(ctx);
      image =
        msg && msg.id === a.id && Date.now() < msg.until
          ? svgUrl(messageKey(a, a.message || '(no message yet)'))
          : svgUrl(agentKey(a, { caption: caption(a), turn: (spin * 360) / SPIN_STEPS }));
    } else image = EMPTY;
    slotAgent.set(ctx, a);
    p.show(ctx, { image, title: '' });
  });
}

function reorder() {
  agents = orderAgents(raw, acked);
  render();
}

// ---- Orca
// A runtime call, or the same call through the CLI when the socket can't be reached (Orca refusing
// the call is an answer, not a reason to retry).
let socketDown = false;
async function orca(method, params, cliArgs) {
  try {
    const result = await call(method, params);
    if (socketDown) log('runtime socket back');
    socketDown = false;
    return result;
  } catch (e) {
    if (e instanceof RuntimeError) {
      log(method, 'refused', e.code);
      return null;
    }
    if (!socketDown) log('runtime socket unavailable, using the CLI:', e.message);
    socketDown = true;
    return cliArgs ? cliResult(await run(ORCA_CLI, [...cliArgs, '--json'], { timeout: 10_000 })) : null;
  }
}

let fetching = false;
let lastFetch = 0;
async function refresh() {
  if (fetching || !keys.size) return;
  if (socketDown && Date.now() - lastFetch < CLI_POLL_MS) return;
  fetching = true;
  lastFetch = Date.now();
  try {
    const next = parseAgents(await orca('agent.list', {}, ['agent', 'list']));
    if (!next) return; // Orca not running or a bad answer: keep the last picture
    raw = next;
    if (!seeded) {
      // first run: everything already finished counts as seen
      for (const a of raw) if (a.state === 'done') acked.set(a.id, a.updatedAt);
      seeded = true;
      saveAcks(raw);
    }
    reorder();
  } finally {
    fetching = false;
  }
}

async function openAgent(a) {
  log('open', a.id, a.kind, a.agent, a.place);
  if (a.status === 'done' || a.status === 'attention') {
    acked.set(a.id, a.updatedAt);
    saveAcks(raw);
    reorder();
  }
  const terminals = a.kind === 'terminal' ? parseTerminals(await orca('terminal.list', {}, ['terminal', 'list'])) : [];
  let target = focusTarget(a, terminals);
  await open('-b', ORCA_BUNDLE);
  if (target.session && (await orca('agentSession.reveal', { sessionId: target.session }))?.ok) return;
  if (target.session) target = worktreeTarget(a); // older Orca, or the socket is down
  if (target.terminal) await orca('terminal.focus', { terminal: target.terminal }, ['terminal', 'switch', '--terminal', target.terminal]);
  else if (target.worktree) await run(ORCA_CLI, ['worktree', 'activate', '--worktree', target.worktree, '--json'], { timeout: 10_000 });
}

function showMessage(ctx, a) {
  showingMessage.set(ctx, { id: a.id, until: Date.now() + MESSAGE_MS });
  render();
  setTimeout(() => {
    showingMessage.delete(ctx);
    render();
  }, MESSAGE_MS);
}

// ---- keys
p.action(ACTION, {
  willAppear: (ctx, { device, payload }) => {
    const c = payload?.coordinates || {};
    keys.set(ctx, { device, row: c.row ?? 0, col: c.column ?? 0 });
    settleThenRender();
    if (!raw.length) refresh();
  },
  willDisappear: (ctx) => {
    keys.delete(ctx);
    slotAgent.delete(ctx);
    showingMessage.delete(ctx);
    settleThenRender();
  },
  ...gestures({
    tap: (ctx) => {
      const a = slotAgent.get(ctx);
      if (a) openAgent(a).catch((e) => log('open failed', e.message));
      else if (agents.length) open('-b', ORCA_BUNDLE); // the "+N more" key, or an empty slot
    },
    longPress: (ctx) => {
      const a = slotAgent.get(ctx);
      if (a) showMessage(ctx, a);
    },
  }),
});

startTicketKey(p);

setInterval(refresh, POLL_MS);
// turn the working glyphs; show() sends only the keys whose image changed
setInterval(() => {
  spin = (spin + 1) % SPIN_STEPS;
  if (agents.some((a) => a.status === 'working')) render();
}, 500);
p.connect();

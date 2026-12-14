// The text selected in the frontmost app, via selection.js (⌘C, then the clipboard is put back).
// Needs Accessibility access for Control Deck.

import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./selection.js', import.meta.url));

// { text } ('' when nothing is selected), or { error }.
export function readSelection() {
  return new Promise((resolve) => {
    execFile('/usr/bin/osascript', ['-l', 'JavaScript', SCRIPT], { timeout: 5000 }, (err, stdout, stderr) =>
      resolve(err ? { error: String(stderr || err.message).trim() } : { text: String(stdout).trim() }),
    );
  });
}

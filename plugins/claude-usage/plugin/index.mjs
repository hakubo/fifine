// AI Usage plugin: rate-limit usage for selectable agents (Claude, Antigravity, Codex, Grok Build,
// …), read from Orca (`orca account list --json`). Each key picks which agents it shows in its
// settings in Control Deck. Tap opens Orca, double tap starts a new Orca chat (⌘⇧B in Orca).

import { gestures } from './lib/gestures.mjs';
import { createPlugin } from './lib/streamdock.mjs';
import {
  ORCA_ARGS,
  ORCA_CLI,
  listProviders,
  parseRateLimits,
  readUsage,
  resolveProviders,
  usageKey,
} from './usage.mjs';

// kept from the Claude-only key, so keys already on the deck carry over
const ACTION = 'com.jakubolek.fifine.claude-usage.limits';
const ORCA_BUNDLE = 'com.stablyai.orca';
// Orca has no deep link for a new chat, so it's Orca's own "New agent tab (default agent)" shortcut
// (⌘⇧B, `tab.newAgent`), pressed once Orca is in front. The keystroke needs Accessibility access
// for Control Deck, which the Linear and Claude Session keys already rely on.
const NEW_CHAT = `
  tell application id "${ORCA_BUNDLE}" to activate
  repeat 20 times
    tell application "System Events" to if (bundle identifier of first process whose frontmost is true) is "${ORCA_BUNDLE}" then exit repeat
    delay 0.1
  end repeat
  tell application "System Events" to keystroke "b" using {command down, shift down}`;

const p = createPlugin('claude-usage');
const keys = new Map(); // context -> provider ids[]
// Orca's last answer; kept when a later call fails, so the key greys out only once it goes stale
let rateLimits = null;

function render() {
  if (!keys.size) return;
  const all = new Set();
  for (const providers of keys.values()) for (const id of providers) all.add(id);
  const { usage, labels } = readUsage(rateLimits, all);
  for (const [ctx, providers] of keys) p.show(ctx, usageKey(usage, { providers, labels }));
}

function setKey(ctx, settings) {
  keys.set(ctx, resolveProviders(settings));
  render();
  if (!rateLimits) refresh();
}

p.action(ACTION, {
  willAppear: (ctx, msg) => setKey(ctx, msg.payload?.settings),
  didReceiveSettings: (ctx, msg) => setKey(ctx, msg.payload?.settings),
  willDisappear: (ctx) => keys.delete(ctx),
  // from the settings panel (../pi/index.html)
  sendToPlugin: (ctx, msg) => {
    if (msg.payload?.request === 'providers') {
      const selected = keys.get(ctx) ?? resolveProviders(null);
      p.send({
        event: 'sendToPropertyInspector',
        action: ACTION,
        context: ctx,
        payload: { providers: listProviders(rateLimits, selected), selected },
      });
    } else if (msg.payload?.settings) {
      setKey(ctx, msg.payload.settings);
    }
  },
  ...gestures({
    tap: () => p.open('-b', ORCA_BUNDLE),
    doubleTap: () => p.osa(NEW_CHAT),
  }),
});

// Orca refreshes each provider's limits itself; asking it is cheap (~0.3 s), so a key is at most
// a minute behind, and the countdowns and passed resets update on the same tick.
let fetching = false;
async function refresh() {
  if (fetching || !keys.size) return;
  fetching = true;
  try {
    const next = parseRateLimits(await p.run(ORCA_CLI, ORCA_ARGS, { timeout: 15_000 }));
    if (next) rateLimits = next;
  } finally {
    fetching = false;
  }
  render();
}

setInterval(refresh, 60_000);
p.connect();

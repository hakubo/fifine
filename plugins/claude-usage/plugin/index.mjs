// AI Usage plugin: rate-limit usage for selectable T3 Code agents (Claude, Antigravity, Codex,
// Grok Build, …), read from T3 Code's provider cache. Each key picks which agents it shows in its
// settings in Control Deck. Tap opens T3 Code, double tap starts a new T3 thread (⌘N in T3).

import { watch } from 'node:fs';
import { gestures } from './lib/gestures.mjs';
import { createPlugin } from './lib/streamdock.mjs';
import { T3_CACHE_DIR, listProviders, readUsage, resolveProviders, usageKey } from './usage.mjs';

// kept from the Claude-only key, so keys already on the deck carry over
const ACTION = 'com.jakubolek.fifine.claude-usage.limits';
const T3_BUNDLE = 'com.t3tools.t3code';
// T3's `t3code://new` link only opens with a prompt ("This link has no prompt."), so a new, empty
// thread is T3's own ⌘N (chat.new), pressed once T3 is in front. The keystroke needs Accessibility
// access for Control Deck, which the Linear and Claude Session keys already rely on.
const NEW_THREAD = `
  tell application id "${T3_BUNDLE}" to activate
  repeat 20 times
    tell application "System Events" to if bundle identifier of first process whose frontmost is true is "${T3_BUNDLE}" then exit repeat
    delay 0.1
  end repeat
  tell application "System Events" to keystroke "n" using command down`;

const p = createPlugin('claude-usage');
const keys = new Map(); // context -> provider ids[]

function render() {
  if (!keys.size) return;
  const all = new Set();
  for (const providers of keys.values()) for (const id of providers) all.add(id);
  const { usage, labels } = readUsage(all);
  for (const [ctx, providers] of keys) p.show(ctx, usageKey(usage, { providers, labels }));
}

function setKey(ctx, settings) {
  keys.set(ctx, resolveProviders(settings));
  render();
}

function watchesFile(file) {
  if (!file) return true;
  for (const providers of keys.values()) {
    if (providers.some((id) => `${id}.json` === file)) return true;
  }
  return false;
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
        payload: { providers: listProviders(selected), selected },
      });
    } else if (msg.payload?.settings) {
      setKey(ctx, msg.payload.settings);
    }
  },
  ...gestures({
    tap: () => p.open('-b', T3_BUNDLE),
    doubleTap: () => p.osa(NEW_THREAD),
  }),
});

// redraw when T3 rewrites any watched provider's cache file
let pending;
try {
  watch(T3_CACHE_DIR, (_e, file) => {
    if (!watchesFile(file)) return;
    clearTimeout(pending);
    pending = setTimeout(render, 50);
  });
} catch (e) {
  // no T3 cache yet (T3 not installed or never run): the 30 s redraw still picks it up later
  p.log('watch failed', e.message);
}
setInterval(render, 30_000); // reset countdowns, windows that reset, and readings going stale
p.connect();

// "AI Usage" key: rate-limit usage for up to four T3 Code agents (Claude, Antigravity, Codex,
// Grok Build, or any other active provider cached in ~/.t3/caches/<provider>.json `usageLimits`).
// Each key picks which agents it shows in its Control Deck settings; default is Claude + Antigravity.
//
// Two-agent layout (default):
//    CLAUDE      AGY      agent label
//    ( 43 )    ( 18 )     outer ring: 5-hour window (number in middle); inner ring: weekly
//    - 62%     - 51%      weekly % (thin tick, like the inner ring)
//   ▬ 2h14    ▬ 4h05      5-hour reset (thick tick, like the outer ring)
//   - 3d4h    - 5d2h      weekly reset (thin tick, like the inner ring)
//
// Single-window agents (like Grok Build, which only has one billing/weekly window) draw a single
// outer ring with its reset time. 1 agent fills the whole key; 3–4 agents use a 2×2 grid.
// The key is drawn whole into the image; the host's title stays empty.

import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { GLYPHS, canvas as makeCanvas, textWidth } from './lib/draw.mjs';
import { dataUrl } from './lib/png.mjs';

export const T3_CACHE_DIR = join(homedir(), '.t3', 'caches');
// default pair on a new key (matches earlier versions so existing deck keys carry over)
export const DEFAULT_PROVIDERS = ['claudeAgent', 'antigravity'];
export const MAX_PROVIDERS = 4;

const CORE_PROVIDERS = [
  { id: 'claudeAgent', name: 'Claude', short: 'CLAUDE', full: 'CLAUDE' },
  { id: 'antigravity', name: 'Antigravity', short: 'AGY', full: 'ANTIGRAVITY' },
  { id: 'codex', name: 'Codex', short: 'CODEX', full: 'CODEX' },
  { id: 'cursor', name: 'Grok', short: 'GROK', full: 'GROK' },
];
const CORE_BY_ID = new Map(CORE_PROVIDERS.map((p) => [p.id, p]));

// older than this and T3 has probably stopped refreshing: the key greys out
const STALE_MS = 30 * 60 * 1000;
// non-core cache files older than this (e.g. removed accounts) stay out of the picker unless already checked
const DISCOVER_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const SIZE = 144;
const BG = '#1b1b1f';
const TRACK = '#2c2c33';
const DIM = '#8a8a96';
const LABEL = '#a0a0ae';
const TEXT = '#f2f2f5';

// orange when getting close, red when nearly out
const LEVELS = [
  { from: 90, color: '#ff3b30' },
  { from: 70, color: '#ff8a00' },
  { from: 0, color: '#4c8dff' },
];
const levelColor = (percent) => LEVELS.find((l) => percent >= l.from).color;

function readCacheFile(provider) {
  try {
    return JSON.parse(readFileSync(join(T3_CACHE_DIR, `${provider}.json`), 'utf8'));
  } catch {
    return null;
  }
}

export function resolveProviders(settings) {
  if (!Array.isArray(settings?.providers)) return [...DEFAULT_PROVIDERS];
  const seen = new Set();
  const out = [];
  for (const id of settings.providers) {
    if (typeof id !== 'string' || !id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= MAX_PROVIDERS) break;
  }
  return out;
}

function sanitizeLabel(raw, maxLen) {
  const clean = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9 -]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const supported = [...clean].filter((ch) => GLYPHS[ch]).join('');
  return (supported.split(' ')[0] || supported).slice(0, maxLen) || '?';
}

export function providerLabel(id, cache, { compact = false } = {}) {
  const display = cache?.displayName;
  if (id === 'cursor' && display) {
    if (/grok/i.test(display)) return 'GROK';
    return sanitizeLabel(display, compact ? 6 : 11);
  }
  const core = CORE_BY_ID.get(id);
  if (core) return compact ? core.short : core.full;
  return sanitizeLabel(display || id, compact ? 6 : 11);
}

// Reads { usage: { id: usageLimits }, labels: { id: { compact, full } } } for the requested providers.
export function readUsage(providers = DEFAULT_PROVIDERS) {
  const usage = {};
  const labels = {};
  for (const id of new Set(providers)) {
    const cache = readCacheFile(id);
    usage[id] = cache?.usageLimits ?? null;
    labels[id] = {
      compact: providerLabel(id, cache, { compact: true }),
      full: providerLabel(id, cache, { compact: false }),
    };
  }
  return { usage, labels };
}

// Providers shown in the Property Inspector checklist: the four core agents plus any other enabled
// T3 cache with recent usage limits, and any provider already checked on this key.
export function listProviders(selected = [], now = Date.now()) {
  const selectedSet = new Set(selected);
  const entries = [];
  const seen = new Set();

  const add = (id, cache) => {
    if (seen.has(id)) return;
    seen.add(id);
    const core = CORE_BY_ID.get(id);
    const summary = summarize(cache?.usageLimits ?? null, now);
    entries.push({
      id,
      name: cache?.displayName || core?.name || id,
      hasData: Boolean(summary),
      stale: Boolean(summary?.stale),
    });
  };

  for (const core of CORE_PROVIDERS) add(core.id, readCacheFile(core.id));

  let files = [];
  try {
    files = readdirSync(T3_CACHE_DIR).filter((f) => f.endsWith('.json')).sort();
  } catch {}

  for (const file of files) {
    const id = file.slice(0, -5);
    if (seen.has(id)) continue;
    const cache = readCacheFile(id);
    if (!cache?.displayName || !cache?.instanceId) continue;
    const limits = cache.usageLimits;
    const checkedAt = Date.parse(limits?.checkedAt ?? '');
    const recent = Boolean(limits?.windows?.length) && now - checkedAt < DISCOVER_MAX_AGE_MS;
    if (selectedSet.has(id) || (cache.enabled !== false && recent)) add(id, cache);
  }

  for (const id of selected) {
    if (!seen.has(id)) add(id, readCacheFile(id));
  }

  // Disambiguate duplicate display names (e.g. a second Claude account)
  const counts = new Map();
  for (const e of entries) counts.set(e.name, (counts.get(e.name) ?? 0) + 1);
  for (const e of entries) {
    if (counts.get(e.name) > 1 && !CORE_BY_ID.has(e.id)) e.name = `${e.name} (${e.id})`;
  }

  return entries;
}

// The most-used window matching `filter`, as { percent, resetsAt }.
// A window whose reset time has passed is back to 0%, even before T3 checks again.
function worstMatching(limits, filter, now) {
  const windows = (limits?.windows ?? [])
    .filter((w) => filter(w) && typeof w.usedPercent === 'number')
    .map((w) => {
      const resetsAt = w.resetsAt ? Date.parse(w.resetsAt) : null;
      return resetsAt && resetsAt <= now ? { percent: 0, resetsAt: null } : { percent: w.usedPercent, resetsAt };
    });
  if (!windows.length) return null;
  return windows.reduce((a, b) => (b.percent > a.percent ? b : a));
}

// One provider's ring summary, or null when T3 has no reading for it.
// Providers with only a billing/monthly window (e.g. Grok Build) return `single: true`.
export function summarize(limits, now = Date.now()) {
  if (!limits) return null;
  const checkedAt = Date.parse(limits.checkedAt ?? '');
  const stale = !(now - checkedAt < STALE_MS);
  const session = worstMatching(limits, (w) => w.kind === 'session', now);
  const weekly = worstMatching(limits, (w) => w.kind === 'weekly', now);
  if (session || weekly) return { session, weekly, single: false, stale };
  const only =
    worstMatching(limits, (w) => w.kind === 'monthly', now) ??
    worstMatching(limits, () => true, now);
  if (!only) return null;
  return { session: only, weekly: null, single: true, stale };
}

function until(ms, now) {
  if (!ms) return '–';
  const minutes = Math.max(0, Math.round((ms - now) / 60_000));
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  // at most 5 glyphs, so a line fits half a key: 6d23h, 3h20, 19h, 42m
  if (d > 0) return h ? `${d}d${h}h` : `${d}d`;
  if (h >= 10) return `${h}h`;
  if (h > 0) return `${h}h${String(m).padStart(2, '0')}`;
  return `${m}m`;
}

// What one agent slot shows, as plain values (also part of the image cache key).
function slot(label, summary, now) {
  if (!summary) {
    return {
      label,
      single: false,
      center: '–',
      centerColor: DIM,
      rings: [0, 0],
      ringColors: [DIM, DIM],
      weekly: { text: '–', color: DIM, tickColor: DIM },
      lines: [
        ['–', DIM],
        ['–', DIM],
      ],
    };
  }
  const { session, weekly, single, stale } = summary;
  const pct = (w) => (w ? Math.round(w.percent) : 0);
  const tone = (w) => (stale || !w ? DIM : levelColor(pct(w)));
  const hot = (w) => !stale && w && pct(w) >= 70;
  const valueColor = (w) => (stale || !w ? DIM : hot(w) ? levelColor(pct(w)) : TEXT);
  return {
    label,
    single,
    center: session ? String(pct(session)) : '–',
    centerColor: valueColor(session),
    rings: [pct(session), pct(weekly)],
    ringColors: [tone(session), tone(weekly)],
    weekly: { text: weekly ? `${pct(weekly)}%` : '–', color: valueColor(weekly), tickColor: tone(weekly) },
    lines: [session, weekly].map((w) => [until(w?.resetsAt, now), hot(w) ? levelColor(pct(w)) : DIM]),
  };
}

// ---- drawing helpers (using shared antialiased canvas in ./lib/draw.mjs)

function drawRing(c, cx, cy, r, width, percent, color) {
  c.arc(r, width, 1, TRACK, 1, cx, cy);
  if (percent > 0) c.arc(r, width, Math.min(100, percent) / 100, color, 1, cx, cy);
}

function drawTick(c, x, cy, len, height, color) {
  c.rect(x, cy - height / 2, x + len, cy + height / 2, color, { r: height / 2 });
}

function drawCenteredTickText(c, cx, y, { tickW, tickH, gap, tickColor, text, h, stroke, color, track = 0.16 }) {
  const tw = textWidth(text, h, track);
  const startX = cx - (tickW + gap + tw) / 2;
  drawTick(c, startX, y + h / 2, tickW, tickH, tickColor);
  c.text(startX + tickW + gap, y, text, { h, stroke, color, track, align: 'left' });
}

// 1 agent: full 144×144 key
function drawSingle(c, col) {
  const cx = SIZE / 2;
  c.text(cx, 5, col.label, { h: 10, stroke: 2, color: LABEL, track: 0.24 });
  if (col.single) {
    const cy = 63;
    drawRing(c, cx, cy, 34, 8.5, col.rings[0], col.ringColors[0]);
    const ch = col.center.length >= 3 ? 16 : 20;
    c.text(cx, cy - ch / 2, col.center, { h: ch, stroke: col.center.length >= 3 ? 3 : 3.6, color: col.centerColor, track: 0.16 });
    const [reset, resetColor] = col.lines[0];
    drawCenteredTickText(c, cx, 114, {
      tickW: 11,
      tickH: 5.5,
      gap: 6,
      tickColor: resetColor,
      text: reset,
      h: 13,
      stroke: 2.3,
      color: resetColor,
    });
    return;
  }
  const cy = 57;
  drawRing(c, cx, cy, 31, 8, col.rings[0], col.ringColors[0]);
  drawRing(c, cx, cy, 20, 4.5, col.rings[1], col.ringColors[1]);
  const ch = col.center.length >= 3 ? 12 : 16;
  c.text(cx, cy - ch / 2, col.center, { h: ch, stroke: col.center.length >= 3 ? 2.4 : 3.0, color: col.centerColor, track: 0.16 });
  drawCenteredTickText(c, cx, 98, {
    tickW: 10,
    tickH: 3.5,
    gap: 6,
    tickColor: col.weekly.tickColor,
    text: col.weekly.text,
    h: 12,
    stroke: 2.2,
    color: col.weekly.color,
  });
  const [sText, sColor] = col.lines[0];
  const [wText, wColor] = col.lines[1];
  const ry = 120;
  const rh = 11;
  drawTick(c, 10, ry + rh / 2, 10, 5.5, sColor);
  c.text(25, ry, sText, { h: rh, stroke: 2.0, color: sColor, track: 0.14, align: 'left' });
  const wW = textWidth(wText, rh, 0.14);
  drawTick(c, SIZE - 10 - wW - 5 - 9, ry + rh / 2, 9, 3, wColor);
  c.text(SIZE - 10, ry, wText, { h: rh, stroke: 2.0, color: wColor, track: 0.14, align: 'right' });
}

// 2 agents: side-by-side twin columns (cx = 36, 108)
function drawColumn(c, cx, col) {
  const span = 32;
  const ringY = 44;
  c.text(cx, 3, col.label, { h: 8, stroke: 1.6, color: LABEL, track: 0.22 });
  drawRing(c, cx, ringY, 24.5, 6, col.rings[0], col.ringColors[0]);
  if (!col.single) drawRing(c, cx, ringY, 16, 3.5, col.rings[1], col.ringColors[1]);
  const ch = col.center.length >= 3 ? 10 : 13;
  c.text(cx, ringY - ch / 2, col.center, { h: ch, stroke: col.center.length >= 3 ? 2.0 : 2.5, color: col.centerColor, track: 0.16 });
  if (col.single) {
    const [reset, resetColor] = col.lines[0];
    drawCenteredTickText(c, cx, 100, {
      tickW: 9,
      tickH: 5,
      gap: 5,
      tickColor: resetColor,
      text: reset,
      h: 11,
      stroke: 2.0,
      color: resetColor,
      track: 0.14,
    });
    return;
  }
  drawCenteredTickText(c, cx, 78, {
    tickW: 8,
    tickH: 3,
    gap: 5,
    tickColor: col.weekly.tickColor,
    text: col.weekly.text,
    h: 11,
    stroke: 2.0,
    color: col.weekly.color,
    track: 0.16,
  });
  const rows = [100, 120];
  col.lines.forEach(([text, color], i) => {
    const rh = 11;
    drawTick(c, cx - span, rows[i] + rh / 2, i === 0 ? 9 : 8, i === 0 ? 5 : 3, color);
    c.text(cx + span, rows[i], text, { h: rh, stroke: 2.0, color, track: 0.14, align: 'right' });
  });
}

// 3 or 4 agents: 72×72 cell in a 2×2 grid
function drawCell(c, ox, oy, col) {
  const cx = ox + 36;
  const ringY = oy + 35;
  c.text(cx, oy + 3, col.label, { h: 7, stroke: 1.4, color: LABEL, track: 0.2 });
  drawRing(c, cx, ringY, 18.5, 4.5, col.rings[0], col.ringColors[0]);
  if (!col.single) drawRing(c, cx, ringY, 12, 2.8, col.rings[1], col.ringColors[1]);
  const ch = col.center.length >= 3 ? 7.5 : 9.5;
  c.text(cx, ringY - ch / 2, col.center, { h: ch, stroke: col.center.length >= 3 ? 1.5 : 1.9, color: col.centerColor, track: 0.15 });
  if (col.single) {
    const [reset, resetColor] = col.lines[0];
    drawCenteredTickText(c, cx, oy + 59, {
      tickW: 7,
      tickH: 3.5,
      gap: 4,
      tickColor: resetColor,
      text: reset,
      h: 8,
      stroke: 1.5,
      color: resetColor,
      track: 0.14,
    });
  } else {
    drawCenteredTickText(c, cx, oy + 59, {
      tickW: 6,
      tickH: 2.5,
      gap: 4,
      tickColor: col.weekly.tickColor,
      text: col.weekly.text,
      h: 8,
      stroke: 1.5,
      color: col.weekly.color,
      track: 0.14,
    });
  }
}

const images = new Map(); // what the key shows -> data url; redrawn only when it changes
function cached(key, draw) {
  if (!images.has(key)) {
    if (images.size > 200) images.clear();
    images.set(key, draw());
  }
  return images.get(key);
}

// What the key shows: { image, title }.
// `usage` is { [providerId]: usageLimits }, or null.
export function usageKey(usage, opts = {}) {
  const { providers = DEFAULT_PROVIDERS, labels = {}, now = Date.now() } =
    typeof opts === 'number' ? { now: opts } : opts;
  const list = providers.slice(0, MAX_PROVIDERS);
  const compact = list.length > 1;
  const slots = list.map((id) => {
    const label = (compact ? labels[id]?.compact : labels[id]?.full) ?? providerLabel(id, null, { compact });
    return slot(label, summarize(usage?.[id], now), now);
  });
  const image = cached(JSON.stringify(slots), () => {
    const c = makeCanvas(SIZE);
    c.fill(BG);
    if (slots.length === 0) {
      c.text(SIZE / 2, 66, 'NO AGENTS', { h: 11, stroke: 2, color: DIM, track: 0.22 });
    } else if (slots.length === 1) {
      drawSingle(c, slots[0]);
    } else if (slots.length === 2) {
      drawColumn(c, 36, slots[0]);
      drawColumn(c, 108, slots[1]);
    } else {
      const origins =
        slots.length === 3
          ? [
              [0, 0],
              [72, 0],
              [36, 72],
            ]
          : [
              [0, 0],
              [72, 0],
              [0, 72],
              [72, 72],
            ];
      slots.forEach((col, i) => drawCell(c, origins[i][0], origins[i][1], col));
    }
    return dataUrl(c.png());
  });
  return { image, title: '' };
}

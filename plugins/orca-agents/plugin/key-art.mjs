// Agent keys in the Graphite look of Agent Deck for Orca (github.com/1am/orca-agent-deck, MIT, by
// 1am): a dark key tinted by state with a bar in the state's colour along the bottom, the agent's
// mark top right, the title in the middle and a state glyph and word at the bottom. A key that needs
// you is flooded with its colour instead. Drawn as SVG; the host renders the text.
// No I/O here, so it can be checked with plain node.
//
// Colours, glyphs, pictograms and the label layout are adapted from Agent Deck for Orca:
// Copyright (c) 2026 1am. MIT License: permission is hereby granted, free of charge, to any person
// obtaining a copy of this software, to deal in the Software without restriction; the above
// copyright notice and this permission notice shall be included in all copies or substantial
// portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.

const FONT = 'Helvetica, Arial, sans-serif';
const MX = 12; // left margin

const ACCENT = { attention: '#ffc845', done: '#45cf86', working: '#6aa6ff', idle: '#8d96a5', more: '#8d96a5', empty: '#3a3d44' };
const TINT = { done: '#11402b', working: '#16305c', idle: '#262a31', more: '#262a31', empty: '#1d1f23' };
const TEXT = '#f3f4f6';
const MUTED = '#8a909a';
const FAINT = '#4a4f57';
const MARK = '#c7cbd2';
const INK = '#17130a'; // text on a flooded key
const BAR = 5;

// Agent marks on a 24 x 24 grid, drawn as strokes (Agent Deck's own glyphs, not vendor artwork).
const PICTOGRAM = {
  claude: '<path d="M12 5v14M5 12h14M7.1 7.1l9.8 9.8M16.9 7.1l-9.8 9.8"/>',
  codex: '<path d="M7 8.5l4.5 3.5L7 15.5M13 16h4.5"/>',
  opencode: '<path d="M9.5 8L5.5 12l4 4M14.5 8l4 4-4 4"/>',
  gemini: '<path d="M12 5q1 5.5 7 7-6 1.5-7 7-1-5.5-7-7 6-1.5 7-7z"/>',
  copilot: '<path d="M4.5 12a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M12.5 12a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M11.5 12h1"/>',
  cursor: '<path d="M7.5 5.5l10 7-4.5 1-2 4.5z"/>',
  shell: '<path d="M10 6.5l-1.2 11M15.2 6.5L14 17.5M6.5 10h11M6 14h11"/>',
};

// State glyphs on a 20 x 20 grid in `c`, cut-outs in `k`; each state has its own shape, so it reads
// without its colour. `turn` rotates the working arc (degrees).
function glyph(status, c, k, turn = 0) {
  switch (status) {
    case 'attention':
      return `<path d="M10 2.2l8.6 15H1.4z" fill="${c}" stroke="${c}" stroke-width="1.2" stroke-linejoin="round"/><path d="M10 8v4.2M10 14.6v.4" stroke="${k}" stroke-width="2.2" stroke-linecap="round"/>`;
    case 'done':
      return `<path d="M4 10.5l4 4 8-9" stroke="${c}" stroke-width="2.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'working':
      return `<g transform="rotate(${turn} 10 10)"><circle cx="10" cy="10" r="7" fill="none" stroke="${c}" stroke-opacity=".25" stroke-width="2.6"/><path d="M10 3a7 7 0 0 1 7 7" stroke="${c}" stroke-width="2.6" fill="none" stroke-linecap="round"/></g>`;
    default:
      return `<circle cx="10" cy="10" r="4.5" fill="${c}"/>`;
  }
}

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// ---- text layout: approximate Helvetica widths (em), greedy wrap, the largest size that fits a box
function glyphWidth(c) {
  if (c === 'm' || c === 'M') return 0.86;
  if (c === 'W') return 0.98;
  if (c === 'w') return 0.74;
  if ('il.,\'":;!|`'.includes(c)) return 0.3;
  if (c === ' ') return 0.28;
  if ('tfrIj()[]{}/\\-'.includes(c)) return 0.36;
  if (c === '…') return 1;
  if (c >= 'A' && c <= 'Z') return 0.68;
  if (c >= '0' && c <= '9') return 0.56;
  return 0.54;
}
export const textWidth = (s, size) => [...s].reduce((w, c) => w + glyphWidth(c), 0) * size;

function fitLine(line, size, width) {
  let l = line.trimEnd();
  while (l && textWidth(`${l}…`, size) > width) l = l.slice(0, -1).trimEnd();
  return `${l}…`;
}

const TOKEN = /[^\s/_.-]+[/_.-]?|\s+/g;
function wrapText(text, size, width) {
  const fits = (s) => textWidth(s, size) <= width;
  const lines = [];
  let cur = '';
  for (const part of text.match(TOKEN) ?? [text]) {
    let w = part.trim() === '' ? ' ' : part;
    if (cur === '' && w === ' ') continue;
    while (!fits(w)) {
      if (cur) lines.push(cur.trimEnd()), (cur = '');
      let n = w.length - 1;
      while (n > 1 && !fits(w.slice(0, n))) n--;
      lines.push(w.slice(0, n));
      w = w.slice(n);
    }
    if (!fits(cur + w)) lines.push(cur.trimEnd()), (cur = w === ' ' ? '' : w);
    else cur += w;
  }
  if (cur.trim()) lines.push(cur.trimEnd());
  return lines;
}

const CAP = 0.72; // cap height / font size
// The name box between the top row and the state row.
const BOX = { top: 50, bottom: 106, width: 116, min: 12, max: 22, line: 1.12, k: 1.04 };

// The largest size (22..12) whose wrapped `text` fits `box`; cut with an ellipsis at 12.
export function layout(text, box = BOX) {
  const t = text.trim().slice(0, 128);
  const fit = (size) => ({
    lines: wrapText(t, size * box.k, box.width),
    max: Math.floor((box.bottom - box.top - size * 0.95) / (size * box.line)) + 1,
  });
  const longest = (size) => Math.max(0, ...(t.match(TOKEN) ?? []).map((w) => textWidth(w.trim(), size * box.k)));
  for (let size = box.max; size > box.min; size--) {
    const { lines, max } = fit(size);
    if (lines.length <= max && longest(size) <= box.width) return { lines, size };
  }
  const { lines, max } = fit(box.min);
  if (lines.length <= max) return { lines, size: box.min };
  const cut = lines.slice(0, max);
  cut[max - 1] = fitLine(`${cut[max - 1]} ${lines[max] ?? ''}`, box.min * box.k, box.width);
  return { lines: cut, size: box.min };
}

// `hex` moved towards white by `amount` (0..1).
function lighten(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v) => Math.round(Math.min(255, v + (255 - v) * amount)).toString(16).padStart(2, '0');
  return `#${ch(n >> 16)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

const svg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144" font-family="${FONT}">${body}</svg>`;
const background = (top, lift) =>
  `<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${lighten(top, lift)}"/></linearGradient></defs><rect width="144" height="144" fill="url(#bg)"/>`;

function mark(agent, color) {
  const p = PICTOGRAM[agent];
  if (p) return `<g transform="translate(108 12)" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</g>`;
  const l = (agent || '?').slice(0, 1).toUpperCase();
  return `<text x="120" y="31" font-size="17" font-weight="700" text-anchor="middle" fill="${color}">${esc(l)}</text>`;
}

function body(lines, size, fg, top = BOX.top) {
  return lines
    .map((l, i) => `<text x="${MX}" y="${(top + CAP * size + i * size * BOX.line).toFixed(1)}" font-size="${size}" font-weight="600" fill="${fg}">${esc(l)}</text>`)
    .join('');
}

// The heading top left (the repo), cut to leave room for the mark.
// Letter-spaced capitals draw about 1.2x as wide as `textWidth` says.
const HEAD_SIZE = 12 * 1.2;
const HEAD_W = 90;
function heading(text, color, opacity = 1) {
  const t = text.toUpperCase();
  const fitted = textWidth(t, HEAD_SIZE) <= HEAD_W ? t : fitLine(t, HEAD_SIZE, HEAD_W);
  return `<text x="${MX}" y="30" font-size="12" font-weight="700" letter-spacing="1.2" fill="${color}" fill-opacity="${opacity}">${esc(fitted)}</text>`;
}

/**
 * One agent key. `a`: { status: attention | done | working | idle, agent, place, title };
 * `caption`: the word at the bottom; `turn`: rotation of the working glyph.
 */
export function agentKey(a, { caption, turn = 0 } = {}) {
  const flood = a.status === 'attention';
  const top = flood ? ACCENT.attention : TINT[a.status] || TINT.idle;
  const fg = flood ? INK : TEXT;
  const accent = flood ? INK : ACCENT[a.status] || ACCENT.idle;
  const { lines, size } = layout(a.title || a.place || '');
  return svg(
    background(top, flood ? 0.16 : 0.06) +
      heading(a.place || '', flood ? INK : MUTED, flood ? 0.7 : 1) +
      mark(a.agent, flood ? INK : MARK) +
      body(lines, size, fg) +
      `<g transform="translate(13 113)">${glyph(a.status, accent, top, turn)}</g>` +
      `<text x="38" y="128.5" font-size="15" font-weight="700" fill="${accent}">${esc(caption)}</text>` +
      (flood ? '' : `<rect y="${144 - BAR}" width="144" height="${BAR}" fill="${ACCENT[a.status] || ACCENT.idle}"/>`),
  );
}

// The last message, held up on the key: plain text on a calm key.
export function messageKey(a, text) {
  const { lines, size } = layout(text, { top: 46, bottom: 134, width: 120, min: 11, max: 16, line: 1.15, k: 1 });
  return svg(background(TINT.idle, 0.06) + heading(a.place || '', MUTED) + mark(a.agent, MARK) + body(lines, size, TEXT, 46));
}

// The overflow key: how many more agents, and how many of those wait for you.
export function moreKey(count, waiting) {
  const flood = waiting > 0;
  const top = flood ? ACCENT.attention : TINT.more;
  const fg = flood ? INK : TEXT;
  return svg(
    background(top, flood ? 0.16 : 0.06) +
      heading('Orca', flood ? INK : MUTED, flood ? 0.7 : 1) +
      `<text x="${MX}" y="${(BOX.top + CAP * 48).toFixed(1)}" font-size="48" font-weight="700" letter-spacing="-1.5" fill="${fg}">+${count}</text>` +
      `<text x="${MX}" y="128.5" font-size="15" font-weight="700" fill="${flood ? INK : MUTED}">${flood ? `${waiting} need you` : 'more'}</text>` +
      (flood ? '' : `<rect y="${144 - BAR}" width="144" height="${BAR}" fill="${ACCENT.more}"/>`),
  );
}

// A slot with no agent: a dashed "+".
export const emptyKey = () =>
  svg(
    background(TINT.empty, 0.06) +
      `<rect x="50" y="50" width="44" height="44" rx="12" fill="none" stroke="${FAINT}" stroke-width="2" stroke-dasharray="5 5"/>` +
      `<path d="M72 63v18M63 72h18" stroke="${FAINT}" stroke-width="2.4" stroke-linecap="round"/>`,
  );

export const svgUrl = (s) => `data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}`;

// "Start Ticket" key: shows the issue open in the Linear desktop app, coloured by what a tap does:
// create an Orca worktree for it with an agent already working on it, or open the worktree it has.
// Hold does the same for the Linear id or link selected in any app. With no issue open, a tap opens
// your assigned issues in Linear. Issues are read through Orca's own Linear connection
// (`orca linear issue`), so the key needs no API key of its own.

import { execFile } from 'node:child_process';
import { readFile, watch } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { dataUrl, tile } from './lib/png.mjs';
import { readSelection } from './lib/selection.mjs';
import { gestures } from './lib/gestures.mjs';
import { wrap } from './lib/text.mjs';
import { ORCA_BUNDLE, ORCA_CLI } from './agents.mjs';
import { assignedUrl, fillPrompt, linearWorkspace, openIssueId, ticketKind, parseWorktrees, repoFor, resolveSettings, teamOf, ticketIdIn, worktreeFor } from './tickets.mjs';

export const TICKET_ACTION = 'com.jakubolek.fifine.orca-agents.ticket';
const REFRESH_MS = 60 * 1000; // re-reads the open issue (its state) and the worktrees
const NOTE_MS = 5000; // how long a "no repo" or error note stays on the key
const CREATE_TIMEOUT_MS = 5 * 60 * 1000; // a worktree's setup (installs) can take a while
// Linear saves each window's URL here within a second of every navigation (see openIssueId)
const LINEAR_DIR = join(homedir(), 'Library/Application Support/Linear');
const LINEAR_CONFIG = join(LINEAR_DIR, 'config.json');
const LINEAR_BUNDLE = 'com.linear';
const LINEAR_POLL_MS = 3000; // backs up the file watch, and notices Linear quitting

// The colour says what a tap does (ticketKind in tickets.mjs).
const KIND = {
  todo: { bg: '#10261a', accent: '#2fbf71', label: 'new worktree' },
  progress: { bg: '#2e2410', accent: '#f5a524', label: 'open worktree' },
  done: { bg: '#221a3a', accent: '#9b7bff', label: 'done' },
  canceled: { bg: '#1b1b1f', accent: '#5b5b66', label: 'canceled' },
  norepo: { bg: '#3a1214', accent: '#ff4d4f', label: 'no repo set' },
};
const IMG = {
  busy: dataUrl(tile({ bg: '#1b1b1f', accent: '#d8d8d8', dot: '#d8d8d8' })),
  none: dataUrl(tile({ bg: '#1b1b1f', dot: '#5b5b66' })),
  error: dataUrl(tile({ bg: '#3a1214', accent: '#ff4d4f', dot: null })),
};
for (const [k, c] of Object.entries(KIND)) IMG[k] = dataUrl(tile({ bg: c.bg, accent: c.accent, dot: c.accent }));

export function startTicketKey(p) {
  const { log, run, open } = p;
  const orca = async (args, timeout = 15_000) => run(ORCA_CLI, args, { timeout });
  const json = (out) => {
    try {
      return JSON.parse(out);
    } catch {
      return null;
    }
  };

  const keys = new Map(); // context -> resolved settings
  const notes = new Map(); // context -> { image, title, until } shown over the ticket
  let worktrees = [];
  let teamKeys = null;
  let linearIssue = null; // the issue open in Linear (with title and state once read), or null
  let workspace = null; // the Linear workspace's URL key, for the assigned-issues link

  // { image, title }: colour and last line say what a tap does
  function ticketFace(issue, settings) {
    const kind = ticketKind(issue, worktrees, settings);
    return { image: IMG[kind], title: [issue.identifier, ...wrap(issue.title || '', 3), KIND[kind].label].join('\n') };
  }

  function render() {
    for (const [ctx, settings] of keys) {
      const note = notes.get(ctx);
      if (note && Date.now() < note.until) p.show(ctx, note);
      else if (linearIssue) p.show(ctx, ticketFace(linearIssue, settings));
      else p.show(ctx, { image: IMG.none, title: 'No ticket\nopen\n\nmy issues' });
    }
  }

  function note(ctx, image, title, ms = NOTE_MS) {
    notes.set(ctx, { image, title, until: Date.now() + ms });
    render();
    if (ms !== Infinity) setTimeout(render, ms + 50);
  }
  const clearNote = (ctx) => (notes.delete(ctx), render());

  async function loadWorktrees() {
    const list = parseWorktrees(await orca(['worktree', 'list', '--json']));
    if (list) worktrees = list;
    return worktrees;
  }

  // An issue by id, through Orca's Linear connection; null when Orca can't read it.
  const issueById = async (id) => json(await orca(['linear', 'issue', id, '--json'], 30_000))?.result?.issue || null;

  // Worktrees and the open issue's state go stale (a ticket moved to Done, a worktree made by hand).
  let fetching = false;
  async function refresh() {
    if (fetching || !keys.size) return;
    fetching = true;
    try {
      await loadWorktrees();
      const id = linearIssue?.identifier;
      if (id) {
        const issue = await issueById(id);
        if (issue && linearIssue?.identifier === id) linearIssue = issue;
      }
      if (!teamKeys) teamKeys = (json(await orca(['linear', 'team', 'list', '--json']))?.result?.teams || []).map((t) => t.key).filter(Boolean);
    } finally {
      fetching = false;
    }
    render();
  }

  const busy = new Set(); // ticket ids being started, so a double press doesn't make two worktrees

  async function start(ctx, issue) {
    const id = issue.identifier;
    if (busy.has(id)) return;
    busy.add(id);
    try {
      note(ctx, IMG.busy, `Starting\n${id}`, Infinity);
      const existing = worktreeFor(id, await loadWorktrees());
      if (existing) {
        log('ticket has a worktree, opening it', id, existing.id);
        await open('-b', ORCA_BUNDLE);
        await orca(['worktree', 'activate', '--worktree', `id:${existing.id}`, '--json']);
        clearNote(ctx);
        p.showOk(ctx);
        return;
      }
      const settings = keys.get(ctx) || resolveSettings(null);
      const kind = ticketKind(issue, worktrees, settings);
      if (kind === 'done' || kind === 'canceled') {
        // a finished ticket with no worktree left: nothing to open, and no reason to start it
        note(ctx, IMG[kind], `${id}\n${KIND[kind].label}\nno worktree`);
        return;
      }
      const repo = repoFor(id, settings);
      if (!repo) {
        log('no repo for team', teamOf(id));
        note(ctx, IMG.error, `No repo for\n${teamOf(id)}\nset it in\nthe key`);
        return;
      }
      log('starting ticket', id, repo, settings.agent);
      const out = await orca(
        ['worktree', 'create', '--repo', `name:${repo}`, '--name', id.toLowerCase(), '--linear-issue', id, '--agent', settings.agent, '--prompt', fillPrompt(settings.prompt, issue), '--no-parent', '--activate', '--json'],
        CREATE_TIMEOUT_MS,
      );
      const res = json(out);
      if (!res?.ok) {
        log('worktree create failed', id, out?.slice(0, 500) ?? 'no output');
        note(ctx, IMG.error, ['Start failed', ...wrap(res?.error?.message || 'see log', 4)].join('\n'));
        return;
      }
      await open('-b', ORCA_BUNDLE);
      clearNote(ctx);
      p.showOk(ctx);
    } finally {
      busy.delete(id);
      refresh();
    }
  }

  async function startSelected(ctx) {
    const sel = await readSelection();
    if (sel.error) log('reading the selection failed', sel.error);
    const id = ticketIdIn(sel.text, teamKeys);
    if (!id) return note(ctx, IMG.error, 'Select a\nLinear id\nor link');
    const issue = await issueById(id);
    if (!issue) return note(ctx, IMG.error, `${id}\nnot found`);
    await start(ctx, issue);
  }

  function setKey(ctx, settings) {
    const first = keys.size === 0;
    keys.set(ctx, resolveSettings(settings));
    render();
    if (first) {
      linearId = undefined; // re-read what Linear shows
      checkLinear().then(refresh);
    }
  }

  async function sendOptions(ctx) {
    const repos = (json(await orca(['repo', 'list', '--json']))?.result?.repos || []).map((r) => r.displayName || r.name).filter(Boolean);
    const agents = (json(await orca(['agent', 'installed', '--json']))?.result?.agents || []).map((a) => ({ id: a.id, name: a.name }));
    p.send({ event: 'sendToPropertyInspector', action: TICKET_ACTION, context: ctx, payload: { repos, agents, teams: teamKeys || [] } });
  }

  p.action(TICKET_ACTION, {
    willAppear: (ctx, msg) => setKey(ctx, msg.payload?.settings),
    didReceiveSettings: (ctx, msg) => setKey(ctx, msg.payload?.settings),
    willDisappear: (ctx) => (keys.delete(ctx), notes.delete(ctx)),
    // from the settings panel (../pi/ticket.html)
    sendToPlugin: (ctx, msg) => {
      if (msg.payload?.request === 'options') sendOptions(ctx);
      else if (msg.payload?.settings) setKey(ctx, msg.payload.settings);
    },
    ...gestures({
      tap: (ctx) => {
        if (linearIssue) return start(ctx, linearIssue).catch((e) => log('start failed', e.message));
        const url = assignedUrl(workspace);
        if (url) open(url);
        else open('-b', LINEAR_BUNDLE);
      },
      longPress: (ctx) => startSelected(ctx).catch((e) => log('start selected failed', e.message)),
    }),
  });

  // ---- the issue open in Linear
  const linearRunning = () =>
    new Promise((resolve) => execFile('/usr/bin/lsappinfo', ['info', '-only', 'pid', '-app', LINEAR_BUNDLE], { timeout: 5000 }, (err, out) => resolve(!err && /pid"?\s*=\s*\d+/i.test(String(out)))));
  const readConfig = () => new Promise((resolve) => readFile(LINEAR_CONFIG, 'utf8', (err, text) => resolve(err ? '' : text)));

  let linearId = null; // id last seen open, to look it up only when it changes
  async function checkLinear() {
    if (!keys.size) return;
    // Linear keeps its last URL after it quits; only an app that's running has it open
    const config = await readConfig();
    workspace = linearWorkspace(config) || workspace;
    const id = (await linearRunning()) ? openIssueId(config) : null;
    if (id === linearId) return;
    linearId = id;
    log('open in Linear', id || '(no issue)');
    if (!id) {
      linearIssue = null;
      return render();
    }
    // show the id at once; title and state follow from Orca
    linearIssue = { identifier: id, title: '' };
    render();
    const issue = await issueById(id);
    if (issue && linearId === id) {
      linearIssue = issue;
      render();
    }
  }

  let debounce;
  try {
    // Linear rewrites the file (or replaces it), so watch the folder
    watch(LINEAR_DIR, (_event, file) => {
      if (file && file !== 'config.json') return;
      clearTimeout(debounce);
      debounce = setTimeout(checkLinear, 100);
    });
  } catch (e) {
    log('watching Linear failed', e.message);
  }
  setInterval(checkLinear, LINEAR_POLL_MS);
  setInterval(refresh, REFRESH_MS);
}

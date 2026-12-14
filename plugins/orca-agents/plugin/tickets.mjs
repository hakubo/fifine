// "Start Ticket" key logic: which Linear ticket to start, which repo it goes in, whether it already
// has a worktree, and the agent prompt. No I/O here, so it can be checked with plain node.

export const DEFAULT_SETTINGS = {
  repos: 'CHAN=buffer-mono', // one "TEAM=repo" per line; repo is an Orca repo name
  defaultRepo: '', // for teams the map doesn't name; empty: those tickets can't start
  agent: 'claude',
  prompt: 'Work on Linear issue {id}: {title}. Read it with `orca linear issue {id} --comments` first.',
};

export function resolveSettings(settings) {
  const s = { ...DEFAULT_SETTINGS };
  for (const k of Object.keys(DEFAULT_SETTINGS)) if (typeof settings?.[k] === 'string' && settings[k].trim()) s[k] = settings[k].trim();
  return s;
}

// "CHAN=buffer-mono\nENG = web" -> Map { CHAN => buffer-mono, ENG => web }
export function parseRepoMap(text) {
  const map = new Map();
  for (const line of String(text || '').split(/[\n,]/)) {
    const m = line.match(/^\s*([A-Za-z][A-Za-z0-9]*)\s*[=:]\s*(\S.*?)\s*$/);
    if (m) map.set(m[1].toUpperCase(), m[2]);
  }
  return map;
}

export const teamOf = (id) => id.split('-')[0].toUpperCase();

// The Orca repo name a ticket goes in, or null.
export function repoFor(id, settings) {
  return parseRepoMap(settings.repos).get(teamOf(id)) || settings.defaultRepo || null;
}

export const fillPrompt = (template, issue) => template.replaceAll('{id}', issue.identifier).replaceAll('{title}', issue.title || '').replaceAll('{url}', issue.url || '');

// `orca worktree list --json` stdout -> worktrees, or null.
export function parseWorktrees(stdout) {
  try {
    const list = JSON.parse(stdout)?.result?.worktrees;
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
}

// The worktree already working on a ticket: linked to it in Orca, or on a branch named after it
// (jakub/chan-123, chan-123-some-slug), as Orca, T3 Code and the Linear watchdog name them.
export function worktreeFor(id, worktrees) {
  const lower = id.toLowerCase();
  const onBranch = new RegExp(`(^|/)${lower}($|[-_])`);
  return (
    worktrees.find(
      (w) =>
        !w.isArchived &&
        ((w.linkedLinearIssue || '').toUpperCase() === id.toUpperCase() || onBranch.test(String(w.branch || '').replace(/^refs\/heads\//, '').toLowerCase())),
    ) || null
  );
}

const LINK_ID = /linear\.app\/[\w-]+\/issue\/([A-Za-z][A-Za-z0-9]{0,9}-\d{1,7})/i;
const ISSUE_ID = /(?<![A-Za-z0-9])([A-Za-z][A-Za-z0-9]{0,9})-(\d{1,7})(?![A-Za-z0-9])/g;

// The Linear issue id in a selection (a link, or an id like CHAN-123 / chan-123 in a branch name),
// or null. teamKeys, when known, limits ids to real teams so UTF-8 or ISO-8601 don't count.
export function ticketIdIn(text, teamKeys) {
  if (!text) return null;
  const link = text.match(LINK_ID);
  if (link) return link[1].toUpperCase();
  const teams = teamKeys?.length ? new Set(teamKeys.map((k) => k.toUpperCase())) : null;
  for (const [, key, n] of text.matchAll(ISSUE_ID)) {
    if (!teams || teams.has(key.toUpperCase())) return `${key.toUpperCase()}-${n}`;
  }
  return null;
}

// The issue open in the Linear desktop app: Linear saves each window's URL to its config.json
// (`windows`, a JSON string of [{ restoreUrl }]) within a second of every navigation. The first
// window showing an issue wins; null when no window shows one (inbox, a project, a view).
export function openIssueId(configText) {
  for (const url of windowUrls(configText)) {
    const m = url.match(LINK_ID);
    if (m) return m[1].toUpperCase();
  }
  return null;
}

// The Linear workspace (its URL key, like "buffer") the app last showed, or null.
export function linearWorkspace(configText) {
  for (const url of windowUrls(configText)) {
    const m = url.match(/linear\.app\/([\w-]+)/i);
    if (m) return m[1];
  }
  return null;
}

// Your assigned issues in the Linear desktop app.
export const assignedUrl = (workspace) => (workspace ? `linear://${workspace}/issues/assigned` : null);

function windowUrls(configText) {
  try {
    const windows = JSON.parse(JSON.parse(configText)?.windows || '[]');
    return (Array.isArray(windows) ? windows : []).map((w) => String(w?.restoreUrl || ''));
  } catch {
    return [];
  }
}

// What a ticket is, and so what a tap on it does (the key's colour):
//   done      Linear says completed: purple; tap opens its worktree if it has one
//   canceled  canceled or duplicate: grey; same
//   progress  has a worktree: orange; tap opens it
//   norepo    no repo for its team: red; tap can't start it
//   todo      anything else: green; tap starts a new worktree
export function ticketKind(issue, worktrees, settings) {
  const type = issue.state?.type;
  if (type === 'completed') return 'done';
  if (type === 'canceled' || type === 'duplicate') return 'canceled';
  if (worktreeFor(issue.identifier, worktrees)) return 'progress';
  if (!repoFor(issue.identifier, settings)) return 'norepo';
  return 'todo';
}

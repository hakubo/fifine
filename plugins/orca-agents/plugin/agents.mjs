// Orca agents as the deck sees them: parsed from Orca's `agent.list` answer, given a key status, and
// ordered for the slots. No I/O here, so it can be checked with plain node.

export const ORCA_CLI = '/Applications/Orca.app/Contents/Resources/bin/orca';
export const ORCA_BUNDLE = 'com.stablyai.orca';

// Orca's states -> key status. `blocked` and `waiting` both mean the agent needs a person (which
// one appears depends on the agent). `done` stays "done" until you open it from the deck.
const STATE = { blocked: 'attention', waiting: 'attention', done: 'done', working: 'working' };
export const RANK = { attention: 0, done: 1, working: 2, idle: 3 };

// short names for agents other than Claude, shown in front of the repo
const AGENT_LABEL = { codex: 'Codex', gemini: 'Gemini', antigravity: 'AGY', grok: 'Grok', cursor: 'Cursor', opencode: 'OpenCode', copilot: 'Copilot' };

// `agent.list` result (`{ agents }`, from the runtime socket or the CLI's `result`) -> agents, or
// null when the answer isn't usable.
export function parseAgents(result) {
  const agents = result?.agents;
  if (!Array.isArray(agents)) return null;
  return agents
    .filter((a) => a && typeof a.orcaSessionId === 'string')
    .map((a) => ({
      id: a.orcaSessionId,
      kind: a.kind === 'terminal' ? 'terminal' : 'chat',
      agent: a.agent || '',
      state: a.state || '',
      worktreeId: a.worktreeId || '',
      paneKey: a.paneKey || '',
      place: a.repo || a.workspace || '?',
      title: cleanTitle(a.title || a.workspace || ''),
      message: (a.lastAssistantMessage || '').replace(/\s+/g, ' ').trim(),
      updatedAt: Number(a.updatedAt) || 0,
    }));
}

// Orca cuts titles with "…"; the key wraps and cuts again, so drop Orca's.
const cleanTitle = (t) => t.replace(/\s+/g, ' ').replace(/…$/, '').trim();

export const agentLabel = (agent) => (agent && agent !== 'claude' ? AGENT_LABEL[agent] || agent : '');

// The key status of an agent. One you've opened from the deck (acked at or after its last update)
// goes quiet until it does something new. That covers "needs you" too: some agents (Codex chats)
// report `waiting` after every finished answer, not only on a real question.
export function statusOf(a, acked) {
  const s = STATE[a.state] || 'idle';
  if ((s === 'done' || s === 'attention') && (acked.get(a.id) ?? -1) >= a.updatedAt) return 'idle';
  return s;
}

// Agents that need you first (attention, finished, working, idle), most recent first within each.
export function orderAgents(agents, acked) {
  return agents
    .map((a) => ({ ...a, status: statusOf(a, acked) }))
    .sort((a, b) => RANK[a.status] - RANK[b.status] || b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
}

// How to bring an agent up in Orca:
//  - a chat by its session (`agentSession.reveal`), which opens the chat tab itself;
//  - a terminal agent's paneKey is "<tabId>:<leafId>" of its terminal, so it's that terminal's
//    handle (`terminal.focus`);
//  - otherwise its worktree (`orca worktree activate`), which the CLI can't do for folder
//    workspaces: those just bring Orca forward.
export function focusTarget(a, terminals = []) {
  if (a.kind === 'chat') return { session: a.id };
  const [tabId, leafId] = a.paneKey.split(':');
  const t = terminals.find((x) => x.tabId === tabId && x.leafId === leafId) || terminals.find((x) => x.tabId === tabId);
  if (t?.handle) return { terminal: t.handle };
  return worktreeTarget(a);
}

export const worktreeTarget = (a) => (a.worktreeId && !a.worktreeId.startsWith('folder:') ? { worktree: `id:${a.worktreeId}` } : {});

// `terminal.list` result -> [{ handle, tabId, leafId }]
export const parseTerminals = (result) => (Array.isArray(result?.terminals) ? result.terminals : []);

// CLI stdout (`{ result }`) -> result, or null.
export function cliResult(stdout) {
  try {
    return JSON.parse(stdout)?.result ?? null;
  } catch {
    return null;
  }
}

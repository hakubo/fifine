# Orca Agents

Puts every agent Orca runs on the deck: Claude, Codex, Gemini or any other, as a chat or in a terminal. Each key shows one agent, its colour shows whether it needs you, and pressing it opens the agent in Orca.

Actions:

- **Orca Agent**: one agent per key. Each key is a slot; add as many as you want.
- **Start Ticket**: the Linear issue you have open. A press creates a worktree for it with an agent already working on it, or opens the one it has.

## Orca Agent

The key is drawn in the Graphite look of [Agent Deck for Orca](https://github.com/1am/orca-agent-deck): the repo (or the workspace, for folder workspaces) top left, the agent's mark top right, its title in the middle, and the state as a glyph and a word at the bottom.

| Key | Meaning |
| --- | --- |
| All yellow, ⚠ `needs you` | Needs you: Orca reports it `blocked` or `waiting` |
| Green, ✓ `done 12m` | Finished since you last opened it |
| Blue, spinning ring, `working` | Working |
| Grey, dot, `idle` | Nothing new: finished or waiting, and you've opened it since |

Agents that need you come first, then finished, working and quiet ones, the most recent first within each. When there are more agents than keys, the last key shows `+N more` (and how many of those wait for you) and opens Orca.

- **Tap** opens the agent in Orca and marks it as seen until it does something new.
- **Hold** shows the agent's last message on the key for a few seconds.

Some agents (Codex chats) report `waiting` after every finished answer, not only on a real question, so a red key you've opened goes grey too. It turns red again on the agent's next update.

On first start, agents that had already finished count as seen, so the deck doesn't light up for work from days ago. What you've seen is kept in `~/Library/Application Support/fifine/orca-agents-acked.json`.

## Start Ticket

The key follows the Linear desktop app: while Linear shows an issue, the key shows that issue. When it shows anything else (the inbox, a project, a view) or isn't running, the key is grey with `No ticket open`, and a tap opens your assigned issues in Linear (`linear://<workspace>/issues/assigned`, the workspace Linear last showed).

The colour says what a tap does, and the last line says it in words:

| Colour | Last line | Ticket | Tap |
| --- | --- | --- | --- |
| Green | `new worktree` | No worktree yet | Creates a worktree with an agent on it |
| Orange | `open worktree` | Has a worktree | Opens it |
| Purple | `done` | Completed in Linear | Opens its worktree if it still has one |
| Grey | `canceled` | Canceled or duplicate | Opens its worktree if it still has one |
| Red | `no repo set` | Its team has no repo in the key's settings | Nothing |

The key turns white while it creates a worktree. A ticket that is In Progress in Linear but has no worktree on this machine is green, since a tap would create one.

| Press | Does |
| --- | --- |
| Tap | Starts the ticket on the key, or opens its worktree; with no ticket open, opens your assigned issues in Linear |
| Hold, with a Linear link or issue id (`CHAN-123`, or `chan-123` in a branch name) selected in any app | Starts that ticket instead |

Starting a ticket runs one Orca command: it creates a worktree named after the ticket in the ticket's repo, links the Linear issue to it, starts the agent with the prompt, and shows it in Orca. The repo's setup script can take a minute.

When the ticket already has a worktree, the key opens that worktree instead of making a second one. A worktree counts when Orca links it to the issue or its branch is named after it (`jakub/chan-123`, `chan-123-slug`), the way Orca, T3 Code and the Linear watchdog automation name them.

The key's settings in Control Deck:

| Setting | Default | |
| --- | --- | --- |
| Team → repo | `CHAN=buffer-mono` | One `TEAM=repo` per line, with the repo as Orca names it (`orca repo list`) |
| Other teams | none | The repo for teams the map doesn't name. With none, those tickets are red and don't start. |
| Agent | Claude | Any agent Orca has installed. Orca starts it as a chat or a terminal, as your settings say. |
| Prompt | `Work on Linear issue {id}: {title}. Read it with orca linear issue {id} --comments first.` | `{id}`, `{title}` and `{url}` are filled in from the ticket |

The worktree's base branch is whatever Orca uses for that repo (`orca repo set-base-ref`). The key doesn't change the ticket's status; the agent or you do that.

Linear saves the URL of each window to `~/Library/Application Support/Linear/config.json` within a second of every navigation; the key watches that file (and checks it every 3 seconds, and whether Linear is still running). It reads nothing from Linear's screen and needs no Accessibility access for this. The open issue's title and state come from `orca linear issue <id>`, through Orca's own Linear connection, so the key needs no API key. They and the worktrees are read again every minute and after each press, so a ticket moved to Done turns purple. Without a Linear connection in Orca, the key shows the issue id only. Reading a selection presses ⌘C in the frontmost app, which needs Accessibility access for Control Deck, as the Linear key's hold does.

## Needs

The Orca desktop app at `/Applications/Orca.app`. Start Ticket also needs Linear connected in Orca. Nothing else: no hooks, no API keys.

## How Orca Agent works

- Every second the plugin asks Orca's runtime socket for `agent.list` (about 10 ms), the way the `orca` CLI does: it reads the socket path and token from `~/Library/Application Support/orca/orca-runtime.json`, and re-reads them after Orca restarts. When the socket can't be reached it runs `orca agent list --json` every 3 seconds instead (about half a second per call). It lists Orca's agents with `state` (`working`, `blocked`, `waiting`, `done`), repo, workspace, title, last message and `updatedAt`. When Orca isn't running, the keys keep their last picture.
- **Terminal agents** open exactly: an agent's `paneKey` is `<tabId>:<leafId>` of its terminal, matched against `terminal.list`, then `terminal.focus`.
- **Chats** open exactly too, with the runtime's `agentSession.reveal`. Without the socket, a tap opens the chat's worktree (`orca worktree activate`); the CLI can't open folder workspaces, so for those it only brings Orca forward.
- Orca has no way to answer an agent's permission prompt from outside, so the key doesn't approve. Approve in Orca.

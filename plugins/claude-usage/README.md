# AI Usage

Shows rate-limit usage for your **T3 Code** agents (**Claude**, **Antigravity**, **Codex**, **Grok Build**, or any other active T3 provider with cached usage limits). Each key picks which agents it displays (up to four) in its Control Deck settings — put one or two agents on separate keys, or up to four on a single key.

New keys default to **Claude** (left) and **Antigravity** (right):

```
┌────────────────────┐
│  CLAUDE     AGY    │   agent name
│  ╭────╮   ╭────╮   │   outer ring: 5-hour window (number in middle)
│  │ 43 │   │ 18 │   │   inner ring: weekly limit
│  ╰────╯   ╰────╯   │
│  - 62%    - 51%    │   weekly limit used
│ ▬ 2h14   ▬ 4h05    │   5-hour window resets in
│ - 3d4h   - 5d2h    │   weekly limit resets in
└────────────────────┘
```

- **1 agent**: fills the whole key with larger rings and both reset times along the bottom.
- **2 agents**: side-by-side twin columns (above).
- **3–4 agents**: compact 2×2 grid with each agent's rings and weekly % (or reset time for single-window agents).
- **Single-window agents** (such as Grok Build, which has one billing/weekly quota instead of separate 5-hour and weekly limits): show a single outer ring with its percentage and reset time.

| Look | Meaning |
| --- | --- |
| Blue ring | Under 70% of that limit used |
| Orange ring, number and reset time | 70% or more: getting close |
| Red ring, number and reset time | 90% or more: nearly rate-limited |
| Middle number | 5-hour % (or the single window's % for single-window agents) |
| `- 62%` line | Weekly % (matches the inner ring) |
| Grey | No reading from T3, or T3's reading is over 30 minutes old |
| `–` | No reading, or that window hasn't started yet (no reset time) |

Antigravity has separate pools (Claude & GPT, Gemini, …). Each Antigravity ring shows the most-used pool of that kind, with that pool's reset time.

| Press | Does |
| --- | --- |
| Tap | Opens T3 Code |
| Double tap | Brings T3 Code forward and presses ⌘N for a new thread. Needs Accessibility access for Control Deck (System Settings → Privacy & Security → Accessibility) |

## Choosing agents per key

Select an **AI Usage** key in Control Deck to open its settings panel and check which agents that key should show (up to 4 per key). Add multiple **AI Usage** keys to split agents across keys (for example, Claude + Antigravity on one key and Codex + Grok Build on another).

## Where the numbers come from

[T3 Code](https://t3.codes) checks each provider's rate limits and caches them in `~/.t3/caches/<provider>.json` (`usageLimits`), including `claudeAgent.json`, `antigravity.json`, `codex.json` and `cursor.json` (Grok Build). The plugin watches those files and redraws the key when they change, and every 30 seconds to update the countdowns. A window whose reset time has passed shows 0% straight away.

Limitations:

- T3 only refreshes the files while it's running. When it's closed the key greys out after 30 minutes.
- This is T3's internal cache, not a public API. If a T3 update changes it, the key shows grey `–`.

## Install

```sh
node scripts/install.mjs claude-usage
```

Older versions read `~/.claude/fifine/usage.json`, written by a Claude Code plugin the installer added to `env.CLAUDE_CODE_PLUGIN_DIRS` in `~/.claude/settings.json`. Installing this version takes that entry back out (backing the file up to `settings.json.bak-fifine` first).

Log: `~/Library/Logs/fifine/claude-usage.log`.

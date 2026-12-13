# AI Usage

Shows rate-limit usage for your agents (**Claude**, **Antigravity**, **Codex**, **Grok Build**, or any other provider Orca reads limits for, such as GitHub Copilot). Each key picks which agents it displays (up to four) in its Control Deck settings — put one or two agents on separate keys, or up to four on a single key.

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
- **Single-window agents** (such as Grok Build, which has one weekly quota instead of separate 5-hour and weekly limits): show a single outer ring with its percentage and reset time.

| Look | Meaning |
| --- | --- |
| Blue ring | Under 70% of that limit used |
| Orange ring, number and reset time | 70% or more: getting close |
| Red ring, number and reset time | 90% or more: nearly rate-limited |
| Middle number | 5-hour % (or the single window's % for single-window agents) |
| `- 62%` line | Weekly % (matches the inner ring) |
| Grey | No reading from Orca, or Orca's reading is over 30 minutes old |
| `–` | No reading, or that window hasn't started yet (no reset time) |

Antigravity has separate pools (Claude & GPT, Gemini, …). Each Antigravity ring shows the most-used pool of that kind, with that pool's reset time.

| Press | Does |
| --- | --- |
| Tap | Opens Orca |
| Double tap | Brings Orca forward and presses ⌘⇧B (New agent tab) for a new chat with your default agent. Needs Accessibility access for Control Deck (System Settings → Privacy & Security → Accessibility) |

## Choosing agents per key

Select an **AI Usage** key in Control Deck to open its settings panel and check which agents that key should show (up to 4 per key). Add multiple **AI Usage** keys to split agents across keys (for example, Claude + Antigravity on one key and Codex + Grok Build on another).

## Where the numbers come from

Orca checks each signed-in provider's rate limits. The plugin asks it once a minute with `orca account list --json` (the `rateLimits` part) and redraws the key, which also updates the countdowns. A window whose reset time has passed shows 0% straight away. Agents Orca has no reading for (not signed in, or not set up in Orca) show grey `–` and are marked "no data" in the settings panel.

Limitations:

- Orca has to be running. When it's closed the plugin keeps the last reading, and the key greys out after 30 minutes.
- The CLI is expected at `/Applications/Orca.app/Contents/Resources/bin/orca`.
- Keys set up before this version used T3 Code's agent ids; they carry over (Claude stays Claude, T3's "Grok" becomes Grok Build).

## Install

```sh
node scripts/install.mjs claude-usage
```

Older versions read `~/.claude/fifine/usage.json`, written by a Claude Code plugin the installer added to `env.CLAUDE_CODE_PLUGIN_DIRS` in `~/.claude/settings.json`. Installing this version takes that entry back out (backing the file up to `settings.json.bak-fifine` first).

Log: `~/Library/Logs/fifine/claude-usage.log`.

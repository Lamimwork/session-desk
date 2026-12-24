<img src="media/icon.png" width="96" align="right" alt="Session Desk owl icon">

# Session Desk for Claude Code

[![VS Marketplace](https://vsmarketplacebadges.dev/version-short/lamimwork.session-desk.svg)](https://marketplace.visualstudio.com/items?itemName=lamimwork.session-desk)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
![VS Code](https://img.shields.io/badge/VS%20Code-%E2%89%A51.85-007ACC)
![No telemetry](https://img.shields.io/badge/telemetry-none-2ea44f)
![Vibe coded](https://img.shields.io/badge/vibe-coded-ff69b4)
![Owl approved](https://img.shields.io/badge/owl-approved%20%F0%9F%A6%89-8A63D2)

**Run several Claude Code sessions at once without losing track of them.** Session Desk is a VS Code sidebar that shows, at a glance, which sessions are working, which are waiting for you and which have a reply you haven't read, and lets you keep them in groups with their own color and emoji.

> **Unofficial add-on**, not affiliated with Anthropic. It runs alongside the official Claude Code extension, only reads its files and never changes them.

<img src="media/screenshots/demo.gif" width="420" alt="A session finishes and gets a blue unread dot, opening it clears the dot, and a collapsed group moves to the top">

## Quick start

You need VS Code 1.85 or later and the official **Claude Code** extension (`anthropic.claude-code`).

1. **Install** Session Desk: search for it in the Extensions view, or run `code --install-extension lamimwork.session-desk`.
2. **Click the owl** in the activity bar, in a workspace where you have used Claude Code. Your sessions are already there.
3. **Make your first group**: right-click a session → **Set Group**, and type a name. Then drag other sessions onto it.

Hover a row for quick actions (rename, in progress, delete); right-click for color, emoji, group, archive and copy. New session, search, unread, view and archive options are in the view's "…" menu.

## Why

Claude Code's own session list is a flat history. Once you have five or ten conversations going (one per project, one per task), you end up clicking through tabs to find the one that finished, the one asking for permission, or the one you named last week. Session Desk turns that list into a desk.

## Features

<img src="media/screenshots/sessions.png" width="371" alt="Sessions in colored groups, with working, needs you, wip and unread marks">

**Know what's going on**
- 🟢 **Live status**: each session shows if it is *working* or *needs you* (idle sessions just get a grey dot), read from Claude Code's live registry. The status bar counts them across all VS Code windows.
- 🔵 **Unread replies**: a session that finished while you were elsewhere gets a blue dot, its group shows "N unread", and the dot clears when you open it. Right-click → Mark as Unread to come back to one later.
- 🌫️ **Fade**: closed sessions, and sessions idle for a while, are drawn faded, so the ones in use stand out.
- 🏷️ **Real names**: each session shows the title Claude Code gave it, or the one you set.
- 💬 **Where you left off**: hover a session to see your latest request in it and the end of Claude's latest answer.
- ✅ **Open tasks per group** (optional, needs a Markdown task list in the workspace): each group shows how many open items of its area are left, and "today" when one of the day's items is its own. See [Tasks](#tasks).
- 📋 **Tasks panel**: the same task list as a folding outline below the sessions, one section per heading with its open-item count, urgent items flagged 🔴 and overdue ones in red. See [Tasks](#tasks).

**Keep it organized**
- 📁 **Groups** with their own emoji and color, and **subgroups** inside them (right-click → New Subgroup…, or type `Parent/Child` in Set Group). Drag a session onto a group to move it; rename a group, drag a group header to reorder it among its siblings, or right-click → Move Group Into… to nest it.
- 🔼 **Collapsed groups on top**: a group you collapse moves above the expanded ones, and a subgroup does the same inside its parent.
- 📂 **Open and closed apart**: each group lists its open sessions first; closed ones wait in a collapsed "Closed" section.
- ◆ **In progress**: mark the sessions that still hold unfinished work (hover → circle icon, or right-click; several at once with a multi-selection). They stay in their group, marked with a yellow ◆ and a `[wip]` tag (a grey dot when open, a grey ring when closed), are never faded, never go into "Closed" or History even when closed, are never archived in bulk, and their group shows "◆ N wip".
- 🗄️ **Archive** a session, or everything older than a date in one go. Archived sessions keep their name, group and color.
- 😀 **Emoji picker**: Set Emoji (for a session or a group) opens a list of about 60 emojis in sections, searchable by name in English or Portuguese ("urgent", "bug", "foto"), with the ones you already use on top. Any other emoji can be pasted in.
- ✏️ Rename, 🎨 color, 🔍 search, 🗑️ delete (to the trash), 📋 copy ID or transcript path.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `sessionDesk.showGroupCounts` | `true` | Show counts next to group names ("(5)", "2 open · 7 closed"). Unread counts are always shown. |
| `sessionDesk.onlyUnread` | `false` | Show only the sessions with an unread reply, archived ones included ("…" menu → Show Only Unread Sessions / Show All Sessions). |
| `sessionDesk.showClosed` | `true` | Show the "Closed" sub-section inside each group. |
| `sessionDesk.groupSessionPrompt` | `/rename {group}` | Prompt typed into the session opened by a group's "New Session in Group" button. |
| `sessionDesk.fadeIdleAfterMinutes` | `10` | Fade a session idle for this many minutes. `0` turns off fading of idle sessions (closed ones are always faded). |
| `sessionDesk.tasksFile` | empty | A Markdown task list, relative to the workspace folder or absolute. See "Tasks" below. Empty turns it off. |
| `sessionDesk.todayHeading` | `Today` | The heading of the task list that holds the day's items. |

## Tasks

If you keep a Markdown task list in the workspace, Session Desk can show where each area stands, next to the sessions that work on it. Set `sessionDesk.tasksFile` (for example `"TODO.md"`).

![Tasks panel](media/screenshots/tasks.png)

```markdown
## Today
- [ ] **Site · fix the menu**

## Later
- [ ] 🔴 **01/12 · Site · write the launch post**: after the review.

### Newsletter
- [ ] **Pick the subject line**
```

- An open item (`- [ ]`) belongs to an area when the area is one of the parts of its bold lead, split on ` · `, or a heading above it. Case and accents are ignored.
- A group shows the count of its area's open items ("2 tasks") and lists them when hovered. By default the area is the group's own name; right-click → **Link to Tasks Tag…** picks another.
- The items under the "today" heading usually repeat items listed elsewhere, so they are not counted: the group shows "today" instead.
- The **📋 Tasks** panel, below the sessions, shows the whole file as an outline: its headings in file order, each folding, with a count of open items (🔴 counts the urgent ones). `##` headings sit on a band and `###` headings take the accent color. Long items wrap; the text after the bold lead shows on one line, and a click expands it. A double-click opens the file at the item; code spans that name a file or folder, and links, open on click. Items under the "today" heading whose bold lead starts with a past date (`DD/MM`) are red. Prose, done items and empty headings are left out, and it updates when the file is saved. Drag the panel anywhere, like any view.
- Done items (`- [x]`) are ignored. The file is never written.

## Feedback

Made by one person. If it helps you, [a short review](https://marketplace.visualstudio.com/items?itemName=lamimwork.session-desk&ssr=false#review-details) helps others find it.

Something broke, or you have an idea? [Open an issue](https://github.com/Lamimwork/session-desk/issues/new/choose); a line or two is enough. Both links are also in the "…" menu.

## How it works

- Sessions open with Claude Code's own command, exactly as they would natively.
- Sessions come from Claude Code's local transcripts in `~/.claude/projects/<encoded-workspace>/*.jsonl`.
- Live status comes from the registry Claude Code keeps in `~/.claude/sessions`.
- Hovering a session shows your latest request and the end of the latest answer, read from the same transcript.
- Both are read-only. Titles are read only when a section is expanded and cached until the transcript changes, so large histories stay fast.
- Your pins, names, groups, colors and emojis live in this extension's own VS Code storage.

## Privacy

Everything stays on your machine. Session Desk only reads local files under `~/.claude`, stores its settings locally and makes **no network requests**. "Send Feedback" and "Rate Session Desk" only open a page in your browser, when you click them.

## Build from source

```bash
git clone https://github.com/Lamimwork/session-desk.git
cd session-desk
npm install
npx @vscode/vsce package
code --install-extension session-desk-*.vsix
```

## Coming from Claude Session Organizer

Session Desk has its own extension ID, so VS Code starts it with empty storage. To bring over your pins, names, groups and colors, copy the old extension's state (the JSON stored in VS Code's `state.vscdb` under the key `sssooonnnggg.claude-session-organizer`) to `import.json` in Session Desk's global storage folder (`.../globalStorage/lamimwork.session-desk/`). It is imported on the next start and renamed to `imported.json`. Settings moved from `claudeSessionOrganizer.*` to `sessionDesk.*`.

## Credits

Session Desk started as a fork of [Claude Session Organizer](https://github.com/sssooonnnggg/claude-session-organizer) by sssooonnnggg (MIT), up to its version 0.7.6: the sidebar, pins, date groups, custom groups, colors, emoji, search and rename come from there. Live status, real names, unread replies, the open/closed split, fading, group colors and emoji, lazy loading and bulk archive were added here.

## License

[MIT](LICENSE)

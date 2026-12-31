# Session Desk guide

Everything the [README](README.md) leaves out: each feature in detail, the settings, the task list rules and how it works.

## Features

**Know what's going on**
- 🟢 **Live status**: each session shows if it is *working* or *needs you* (idle sessions just get a grey dot), read from Claude Code's live registry. The status bar counts them across all VS Code windows.
- ● **Unread replies**: a session that finished while you were elsewhere gets a dot at its right, its group shows "N unread", and the dot clears when you open it. Right-click → Mark as Unread to come back to one later.
- 🌫️ **Fade**: closed sessions, and sessions idle for a while, are drawn faded, so the ones in use stand out.
- 🏷️ **Real names**: each session shows the title Claude Code gave it, or the one you set.
- 💬 **Where you left off**: hover a session to see your latest request in it and the end of Claude's latest answer.
- ✅ **Open tasks per group** (optional, needs a Markdown task list in the workspace): each group shows how many open items of its area are left, and "today" when one of the day's items is its own. See [Tasks](#tasks).
- 📋 **Tasks panel**: the same task list as a folding outline below the sessions, one section per heading with its open-item count, urgent items flagged 🔴 and overdue ones in red. See [Tasks](#tasks).

**Keep it organized**
- 📁 **Groups** with their own emoji and color, and **subgroups** inside them (right-click → New Subgroup…, or type `Parent/Child` in Set Group). Drag a session onto a group to move it; rename a group, drag a group header to reorder it among its siblings, or right-click → Move Group Into… to nest it.
- 🗂️ **Desks**: named sets of groups, to see one area of work at a time. See [Desks](#desks).
- 🔼 **Collapsed groups on top**: a group you collapse moves above the expanded ones, and a subgroup does the same inside its parent. It is also drawn faded, and gets its color back when expanded.
- 📂 **Open and closed apart**: each group lists its open sessions first; closed ones wait in a collapsed "Closed" section.
- ◆ **In progress**: mark the sessions that still hold unfinished work (hover → circle icon, or right-click; several at once with a multi-selection). They stay in their group, marked with a ◆, a `[wip]` tag and a yellow dot at the left (a ring when closed), are never faded, never go into "Closed" or History even when closed, are never archived in bulk, and their group shows "◆ N wip".
- 🗄️ **Archive** a session, or everything older than a date in one go. Archived sessions keep their name, group and color.
- 😀 **Emoji picker**: Set Emoji (for a session or a group) opens a list of about 60 emojis in sections, searchable by name in English or Portuguese ("urgent", "bug", "foto"), with the ones you already use on top. Any other emoji can be pasted in.
- ✏️ Rename, 🎨 color, 🔍 search, 🗑️ delete (to the trash), 📋 copy ID or transcript path.

## Desks

A desk is a named set of groups. Click the layers button in the sessions header (VS Code shows it while the mouse is over the view) to switch desks, make one or edit the one on screen.

<img src="media/screenshots/desks.png" width="602" alt="The desk menu: two desks with their unread counts, All, New Desk and Edit">

- A desk shows its groups, with their subgroups, and the open sessions that have no group. **All** shows everything, including the History and the archived sessions with no group.
- The header names the desk on screen and says how many unread sessions it leaves out ("2 unread elsewhere"). The status bar counts every desk.
- A group can be in several desks. Renaming or moving a group keeps it in its desks, and a group made while a desk is on screen joins that desk.
- Group colors belong to each desk. A new desk starts with a copy of the ones in All or with the default ones; from then on, a color set in a desk stays in it, and one set in All stays in All. Edit → Group colors… starts over. Emojis and names are the same everywhere.
- Mark All as Read and Archive Old Sessions… act only on what the desk shows. Search looks everywhere.
- The Tasks panel can show the file of the settings, a file of the desk's own, or nothing.
- Desks are shared by all VS Code windows; each workspace folder remembers which one is on screen. Deleting a desk keeps its groups and sessions.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `sessionDesk.showGroupCounts` | `true` | Show counts next to group names ("(5)", "2 open · 7 closed"). Unread counts are always shown. |
| `sessionDesk.onlyUnread` | `false` | Show only the sessions with an unread reply, archived ones included ("…" menu → Show Only Unread Sessions / Show All Sessions). |
| `sessionDesk.showClosed` | `true` | Show the "Closed" sub-section inside each group. |
| `sessionDesk.groupSessionPrompt` | `/rename {group}` | Prompt typed into the session opened by a group's "New Session in Group" button. |
| `sessionDesk.fadeIdleAfterMinutes` | `10` | Fade a session idle for this many minutes. `0` turns off fading of idle sessions (closed ones are always faded). |
| `sessionDesk.tasksFile` | empty | A Markdown task list, relative to the workspace folder or absolute. See "Tasks" below. Empty turns it off. |
| `sessionDesk.treesFile` | empty | A Markdown map of conversations, relative to the workspace folder or absolute. See "Trees" below. Empty turns it off. |
| `sessionDesk.todayHeading` | `Today` | The heading of the task list that holds the day's items. |
| `sessionDesk.inbox` | `false` | Let Claude organize your sessions and groups. See "Inbox" below. |

## Inbox

With `sessionDesk.inbox` on, Claude (or any program running as you) can organize the list for you. Ask it something like "read `~/.claude/session-desk/state.json` and put the sessions about the site in one group". It works through files in `~/.claude/session-desk/`:

| File | What it is |
| --- | --- |
| `state.json` | A readable copy: sessions of every folder (title, group, color, emoji, archived), groups in order, desks. It also explains how to write a request. Editing it changes nothing. |
| `inbox/<name>.json` | A request. It leaves the folder once answered. |
| `results/<name>.json` | The answer: `applied`, `rejected` (nothing changed) or `failed`, with what was done or what is wrong. |
| `backups/<name>.json` | Everything as it was before the request. |

```json
{
  "note": "Tidy up the site",
  "actions": [
    { "do": "createGroup", "group": "Work/Site", "sessions": ["<session id>"], "color": "Teal" },
    { "do": "renameGroup", "from": "Misc", "to": "Home" },
    { "do": "archive", "sessions": ["<session id>"] }
  ]
}
```

| Action | Fields |
| --- | --- |
| `move` | `sessions`, `to` (an existing group, or `null` for none) |
| `archive`, `unarchive` | `sessions` |
| `createGroup` | `group`, `sessions` (at least one: a group exists while it holds a session), `color`? |
| `renameGroup` | `from`, `to` (full paths, so it also moves a group), `merge`: `true` to join an existing group |
| `orderGroups` | `groups` with the same parent, first to last; the ones left out follow |
| `colorGroup` | `group`, `color` (a name from the menu, or `null`), `desk`? (only in that desk) |
| `createDesk` | `name`, `groups`, `emoji`?, `colors`? (a copy of All's when left out) |
| `editDesk` | `desk` (name or id), and any of `name`, `groups`, `emoji`, `colors` |

- Actions run in order, and if one is wrong none is applied. There is no action that deletes a session.
- To undo, use the button in the notice, **Undo an Inbox Request…** in the "…" menu, or a request with `{ "undo": "<name>" }`. Only what the request changed goes back; what you changed since then stays.
- With several windows open, one applies the request and the others redraw.

## Tasks

If you keep a Markdown task list in the workspace, Session Desk can show where each area stands, next to the sessions that work on it. Set `sessionDesk.tasksFile` (for example `"TODO.md"`).

<img src="media/screenshots/tasks.png" width="397" alt="Tasks panel: a Markdown task list as an outline, with counts, urgent items and an overdue one in red">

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

## Trees

Sometimes a point of one conversation deserves a conversation of its own. If you (or a Claude Code skill) keep a map of those in a Markdown file, set `sessionDesk.treesFile` (for example `"tree.md"`) to see it as a panel.

```markdown
## 🌳 [New site](vscode://anthropic.claude-code/open?session=<session id>) · 27/12

### Design
- [ ] Menu on small screens
  - 🌿 **[Offshoot 1](vscode://anthropic.claude-code/open?session=<session id>)**: Mobile menu
    - Origin: "it does not fit on a phone…"
    - [ ] Test on Android
- [ ] Pick the font
- [x] Colors
  - ✅ **Offshoot 2**: palette `a1b2c3d4`
    - Conclusion: two colors are enough
```

<img src="media/screenshots/trees.png" width="397" alt="Trees panel: a conversation, the ones opened from it with their live state, and what is still open">

- A `## 🌳` heading is a **trunk**. A 🌿 item is an open **offshoot**, ✅ a closed one, and offshoots can have offshoots (`1.1`). The conversation comes from the link, or from the first 8 characters of its id in backticks.
- The panel lists each trunk's offshoots first, then its open points. A point with an offshoot is not repeated: hover the offshoot to see where it came from. Done points are left out.
- Rows have the live state, the unread dot and the fading of the sessions list. Click one to open its conversation, or a point to open the file at it. An offshoot linked with `?prompt=` instead of `?session=` has not started: a click opens a new conversation with that text typed in.
- In the sessions list, a trunk is marked 🌳 and an offshoot 🌿 with its number.
- In a desk, the panel shows the trees with a conversation in one of its groups, and those with no conversation in any group.
- The file is never written.

## How it works

- Sessions open with Claude Code's own command, exactly as they would natively.
- Sessions come from Claude Code's local transcripts in `~/.claude/projects/<encoded-workspace>/*.jsonl`.
- Live status comes from the registry Claude Code keeps in `~/.claude/sessions`.
- Hovering a session shows your latest request and the end of the latest answer, read from the same transcript.
- Both are read-only. Titles are read only when a section is expanded and cached until the transcript changes, so large histories stay fast.
- Your pins, names, groups, colors and emojis live in this extension's own VS Code storage.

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

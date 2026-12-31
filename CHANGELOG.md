# Changelog

## Unreleased

- A collapsed group is drawn faded, name and folder icon, so the expanded ones stand out. Its color comes back when you expand it. The grey is darker than the sessions' and can be changed (`sessionDesk.collapsedGroup` in `workbench.colorCustomizations`).

## 1.10.0

- **Trees panel** (off until `sessionDesk.treesFile` is set): when a point of one conversation is resolved in another, a Markdown file can keep the map. The panel shows each trunk with its offshoots, their live state and what is still open; a click opens the conversation. The file is only read.
- In the sessions list, a trunk is marked 🌳 and an offshoot 🌿 with its number.
- In a desk, the panel shows the trees that have a conversation in it.

## 1.9.0

- **Inbox** (off by default, `sessionDesk.inbox`): Claude can organize your sessions for you. Session Desk keeps a readable copy of your sessions, groups and desks in `~/.claude/session-desk/state.json`, and applies the requests left in the `inbox` folder next to it: move, archive and unarchive sessions; create, rename, order and color groups; make and edit desks. Sessions are never deleted.
- Each request is checked whole before anything changes, backed up, and answered with what was done. Undo it from the notice, or with **Undo an Inbox Request…** in the "…" menu; what you changed since then stays. With several windows open, only one applies each request.
- Fixed: the import from Claude Session Organizer could lose a setting when other changes were saved at the same moment, at startup. Renaming a group now saves everything at once, for the same reason.

## 1.8.0

- **Desks**: a desk is a named set of groups. The new button in the sessions header switches between them, and the list shows only that desk's groups, with their subgroups. "All" shows everything, as before. Making, editing or deleting a desk never moves a session.
- Open sessions with no group show in every desk, so a new conversation is never out of sight. The header names the desk on screen and counts the unread sessions it leaves out; the status bar still counts everything.
- Each desk has its own group colors: start with a copy of the ones in All or with the default ones, and change them without touching All.
- Each desk can use the tasks file of the settings, its own, or none.
- In a desk, Mark All as Read and Archive Old Sessions… act only on what the desk shows. Search still looks everywhere.

## 1.7.0

- Session names are only ever the default text color or grey, so they can't be mistaken for a group that uses the same color. Unread sessions keep the ● mark and wip sessions the ◆ mark, without the blue and yellow names.
- The yellow of a wip session is now on the dot at its left: full when the session is open, a ring when it is closed.
- 13 more group colors: Crimson, Coral, Peach, Sand, Olive, Mint, Emerald, Sky, Cobalt, Lavender, Violet, Plum and Slate.

## 1.6.1

- Shorter store page and description. The full feature list, settings and task rules moved to the [guide](GUIDE.md). Nothing changes in the extension itself.

## 1.6.0

- **Collapsed groups go on top**: collapsing a group moves it above the expanded ones, and a collapsed subgroup goes to the top of its parent. Your own order is kept inside each part, and Move Group Up/Down works within it.
- Groups have a solid folder icon instead of an outlined one, so folders stand apart from sessions.
- **Mark as Unread**: right-click a read session (or several). The menu now offers only the one that applies, Mark as Read or Mark as Unread. A session marked unread while it is on screen stays unread until you leave it and come back.
- **Send Feedback** and **Rate Session Desk**, at the end of the sessions "…" menu and in the Command Palette. They open the GitHub issue page and the Marketplace review page in your browser; nothing is sent by the extension, and it never asks on its own.
- README: a three-step quick start at the top, a Feedback section, an animated demo and a new screenshot.

## 1.5.0

- The sessions header is down to its title: New Session, Search, Archive Old Sessions… and Refresh moved into the "…" menu, which now reads in four parts (session · unread · view · maintenance).
- The Today section at the top of the sessions list is gone: the Tasks panel already shows the day's items. Groups still show "today" when one of them is theirs, and `sessionDesk.todayHeading` still names that heading.

## 1.4.2

- New Marketplace icon: the owl from the activity bar, in white on the same clay square, in place of the pushpin.

## 1.4.1

- First release on the VS Code Marketplace (`lamimwork.session-desk`). No change in behavior.

## 1.4.0

- **Set Emoji** (for a session or a group) opens a list to pick from instead of an empty box: about 60 emojis in sections (status, work, writing and media, topics, colors), searchable by name in English or Portuguese ("urgent", "bug", "foto"), with the ones already in use on top. Any other emoji can still be pasted in, and "Remove emoji" clears it.
- New activity bar icon: an owl, awake and watching your sessions, in place of the pushpin. One eye is a full dot and the other a ring: the open and closed wip marks.
- A closed wip session shows a grey ring the same size as the dot of an open session, instead of a larger yellow dot: the fill tells open from closed, and the size no longer jumps.

## 1.3.1

- Tasks panel: headings stand apart from items. "##" headings sit on a band with the sidebar header color, "###" headings take the accent color, and item text is no longer bold.

## 1.3.0

- **📋 Tasks panel**: a second view under Sessions that shows the tasks file as a folding outline, faithful to the file: its headings in order, each with its open items and a count (🔴 for the urgent ones). Long items wrap instead of being cut; the rest of an item shows on one line and expands on click. Double-click an item to open the file at its line; paths in code spans and links open on click. Dated items under the "today" heading turn red once the date has passed. It updates on save, remembers which sections are folded, and never writes the file. Shown only when `sessionDesk.tasksFile` is set.

## 1.2.2

- A group's folder icon shows whether it is open: an open folder when expanded, a closed one when collapsed, in the group's color. Easier to tell at a glance than the chevron alone.
- Shorter session rows: statuses go in brackets before the time, and "in progress" becomes "wip": `[wip] [working] 5 min ago`. Groups show "◆ N wip".

## 1.2.1

- Idle sessions no longer say "idle" in their row or tooltip: idle is the usual state, and the grey dot already shows it. "working" and "needs you" stay.

## 1.2.0

- **In progress** replaces **Pin**. Mark a session (hover → circle icon, or right-click → Mark as In Progress; works on a multi-selection) to flag that it still holds unfinished work. Unlike a pin, it does not move the session: it stays in its group, with its name in yellow, a ◆ badge and "in progress" before its status, and is never faded. A closed session in progress stays with the open ones of its group (or in Ungrouped) instead of "Closed" or History. Groups show "◆ N in progress"; Archive Old Sessions… leaves them alone.
- **Show Only Unread Sessions** in the view's "…" menu (setting `sessionDesk.onlyUnread`): the list shows just the sessions with an unread reply, archived ones included, newest first; "unread only" appears next to the view's title. **Show All Sessions** brings the full list back.
- Removed: the Pinned section, the Pin/Unpin buttons and the pin sync from editor tabs. Old pins are not carried over.

## 1.1.0

- **Open tasks per group**: point `sessionDesk.tasksFile` at a Markdown task list and each group shows how many open items (`- [ ] **Area · do the thing**`) carry its name, as a part of the bold lead or as a heading above the item ("3 tasks"). Hover the group for the list. A group whose name differs from the area: right-click → **Link to Tasks Tag…**. The link follows the group when it is renamed or moved.
- **Today section**: the items under the task list's "today" heading (`sessionDesk.todayHeading`) are listed at the top of the sessions list, in a section that collapses; click one to open the file at its line. Those items are not counted in the groups: a group with one of them shows "today".
- **Where you left off**: hovering a session shows your latest request in it and the end of Claude's latest answer, read from the transcript.
- The file is only read. Without `sessionDesk.tasksFile`, nothing changes.

- **Subgroups**: a group can hold other groups. Right-click a group → **New Subgroup…** (then pick the sessions that go in it), or type `Parent/Child` in **Set Group**. **Move Group Into…** puts a group, with its subgroups, inside another one or back at the top level. Subgroups have their own color, emoji, order and "Closed" section; a parent's counts include its subgroups. Renaming a group carries its subgroups along. Existing groups are unchanged; `/` is now the separator, so a group name can't contain it.
- **Rename Group**: pencil icon on a custom group's header (also in its right-click menu). Sessions, emoji, color and position follow the new name. Renaming to the name of another group offers to merge the two.
- **Reorder groups**: drag a group header onto another group to take its place, or right-click → **Move Group Up** / **Move Group Down**. The order is saved; new groups appear after the ordered ones, alphabetically.

- **Hide Closed Sessions** / **Show Closed Sessions** in the view's "…" menu (setting `sessionDesk.showClosed`): hides the "Closed" sub-section inside each group. Closed sessions stay in Search and History.
- More colors: groups gain Pink, Magenta, Teal, Cyan, Lime, Gold, Brown, Indigo and Gray (contributed theme colors, overridable by themes); sessions gain Black, White, Pink, Light Blue and Gray markers.
- Pinned sessions are never faded, whether idle or closed.
- Set Group: typing a new name in the group list now offers "Create group …" (before, Enter closed the list and nothing happened, or picked a near-matching group). The new-group name box no longer closes when focus moves away.

## 1.0.0

- Now **Session Desk for Claude Code**, an independent project (publisher `lamimwork`, ID `lamimwork.session-desk`). Commands, view and settings moved from `claudeSessionOrganizer.*` to `sessionDesk.*`.
- One-time import of the old extension's pins, names, groups and colors from `import.json` in the global storage folder (see README).
- 0.7.6 and earlier are the original Claude Session Organizer; 0.7.7 to 0.7.11 were this fork's builds under the old name.

## 0.7.11

- Fix: group names and the "Closed" sections no longer flash without their color or fade for an instant. The extension used to tell VS Code that every decoration had changed on each refresh (every message written by any session); now it only re-sends the ones that really changed.

## 0.7.10

- Faded rows: closed sessions, and sessions idle for more than 10 minutes, have their name drawn in the theme's disabled color, so the sessions really in use stand out. The delay is the setting `claudeSessionOrganizer.fadeIdleAfterMinutes` (0 = don't fade idle sessions). A session with an unread reply is never faded. A group's "Closed" sub-section header is faded too.

## 0.7.9

- Unread replies: when a session finishes working and you are not looking at it, it gets a blue dot, its group header shows "N unread", and the status bar counts them. Opening the session (from the list or by switching to its editor tab) clears it; there is also "Mark as Read" on a session and "Mark All as Read" in the view menu.
- Group look: right-click a custom group → "Set Group Emoji" or "Set Group Color" (colors the folder icon and the name, following the theme). Font, size and background can't be changed by extensions.
- "Hide Group Counts" / "Show Group Counts" in the view menu (setting `claudeSessionOrganizer.showGroupCounts`): hides the "(5)" and "2 open · 7 closed" next to group names. Unread counts stay.

## 0.7.8

- Split open and closed sessions, using Claude Code's live registry: each custom group lists its open sessions, with the closed ones in a collapsed "Closed" sub-section; open sessions without a group go to "Ungrouped", closed ones to a collapsed "History" (by date). Pinned and Archived are unchanged. Without the registry, the previous layout is kept.
- Load much less: the list is built from file dates only, and titles are read when a section is expanded, then cached until the transcript changes. Refreshes triggered by transcript writes are batched.
- New "Archive Old Sessions…" button: archive sessions not used for more than 7, 14, 30, 60 or a custom number of days, after a confirmation with the count. Open and pinned sessions are never archived, and archived sessions keep their group.

## 0.7.7

- Show the session's real name: the one set by the user (`custom-title`), else Claude Code's auto title (`ai-title`), else the first prompt. Also skip the `<local-command-caveat>` and `<browser_instruction>` blocks the VS Code extension injects, which were showing up as titles.
- Show live state per session (working / needs you / idle), read from the registry Claude Code keeps in `~/.claude/sessions`, plus a status-bar count of sessions working or waiting for you.

## 0.7.6

- Remove the list ↔ editor-tab selection sync entirely (it kept fighting with clicking to open). Clicking a session just opens it now; the list selection is left to VS Code's native behavior, so it no longer jumps to a different session.

## 0.7.5

- Fix: clicking a session in the list no longer has its selection stolen by another. The active-tab→list sync (added in 0.7.3) fought with clicking to open — when opening a session didn't focus its editor tab, the list jumped to whatever tab was active. Removed it; opening or searching a session still reveals and selects it.

## 0.7.4

- Fix: clicking a session in the list could select a different one. The list↔active-tab sync now follows the globally active tab (debounced) instead of misfiring on per-group active state.

## 0.7.3

- Opening or switching to a session now reveals it in the list: its group expands and the row is selected.

## 0.7.2

- Add a New Session (➕) button in the view title to start a fresh Claude Code session.

## 0.7.1

- Fix: expanded groups no longer collapse when the list refreshes (e.g. while a session is being written). Each group's expand/collapse state is now preserved across refreshes.

## 0.7.0

- Archive sessions: right-click → Archive moves a session into a collapsed "Archived" group at the bottom (keeping its pin, group, color, and emoji); Unarchive restores it.

## 0.6.3

- Drag sessions onto a group (or Ungrouped) to organize them.
- Show the session count in each group header.

## 0.6.2

- Expand the Pinned and Today groups by default; collapse the others.
- Add a 📌 to the view title.

## 0.6.1

- Renamed to **Claude Session Organizer** (formerly "Toolkit for Claude Code") to better reflect its focus on organizing sessions.

## 0.6.0

- Pin sync: pinning a session's editor tab now also pins it in the list (one-way; unpinning the tab does nothing). Works for sessions opened from the Toolkit list.

## 0.5.2

- Rewrite the README and add a screenshot of the session sidebar.

## 0.5.1

- Unify the pin icon across the activity bar, the session list, and the Marketplace icon (now the native VS Code pushpin).

## 0.5.0

- Set a **color dot** and an **emoji** per session, shown at the start of its label.
- Organize sessions into **custom groups** — when any group is used, the list groups by your groups (Pinned → groups → Ungrouped) instead of by date.

## 0.4.0

- Search sessions by name (search icon in the view title, or "Search Sessions" in the command palette).
- Rename and delete are now inline hover buttons on each session row.

## 0.3.0

- Rename sessions with custom names (right-click → Rename; empty resets to auto title).
- Group sessions by date: Pinned, Today, Yesterday, Previous 7 Days, Previous 30 Days, Older.
- Delete a session (moved to the OS trash, with confirmation).
- Copy a session's ID or transcript path.

## 0.1.1

- Add a Marketplace icon.
- Add a Simplified Chinese README with a language switcher.

## 0.1.0

- Initial release.
- 📌 Session pinning: a sidebar view listing the current workspace's Claude Code
  sessions, with a **Pinned** group that keeps important sessions on top.
- Click a session to open it via the official Claude Code extension.
- Auto-refresh on session changes, plus a manual refresh button.

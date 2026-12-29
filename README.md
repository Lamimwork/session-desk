<img src="media/icon.png" width="96" align="right" alt="Session Desk owl icon">

# Session Desk for Claude Code

[![VS Marketplace](https://vsmarketplacebadges.dev/version-short/lamimwork.session-desk.svg)](https://marketplace.visualstudio.com/items?itemName=lamimwork.session-desk)
[![CI](https://github.com/Lamimwork/session-desk/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Lamimwork/session-desk/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
![VS Code](https://img.shields.io/badge/VS%20Code-%E2%89%A51.85-007ACC)
![No telemetry](https://img.shields.io/badge/telemetry-none-2ea44f)
![Vibe coded](https://img.shields.io/badge/vibe-coded-ff69b4)
![Owl approved](https://img.shields.io/badge/owl-approved%20%F0%9F%A6%89-8A63D2)

**Run several Claude Code sessions at once without losing track of them.** Session Desk is a VS Code sidebar that shows, at a glance, which sessions are working, which are waiting for you and which have a reply you haven't read, and lets you keep them in groups with their own color and emoji.

> **Unofficial add-on**, not affiliated with Anthropic. It runs alongside the official Claude Code extension, only reads its files and never changes them.

<img src="media/screenshots/demo.gif" width="720" alt="A session finishes and gets an unread dot, opening it clears the dot, and the desk button switches between two sets of groups">

## Quick start

You need VS Code 1.85 or later and the official **Claude Code** extension (`anthropic.claude-code`).

1. **Install** Session Desk: search for it in the Extensions view, or run `code --install-extension lamimwork.session-desk`.
2. **Click the owl** in the activity bar, in a workspace where you have used Claude Code. Your sessions are already there.
3. **Make your first group**: right-click a session → **Set Group**, and type a name. Then drag other sessions onto it.

Hover a row for quick actions (rename, in progress, delete); right-click for color, emoji, group, archive and copy. New session, search, unread, view and archive options are in the view's "…" menu.

## Why

With five or ten conversations going, Claude Code's flat history makes you click through tabs to find the one that finished or needs you.

## Features

<img src="media/screenshots/sessions.png" width="397" alt="A desk with its colored groups, and sessions marked as working, needs you, wip and unread">

**Know what's going on**
- 🟢 **Live status**: see which sessions are working or need you, with a total in the status bar.
- 🔵 **Unread replies**: sessions that finished while you were away get a dot until you open them.
- 💬 **Where you left off**: hover a session to see your last request and Claude's answer.

**Keep it organized**
- 📁 **Groups and subgroups**: give them a color and emoji, and drag sessions between them.
- 🗂️ **Desks**: switch between sets of groups, to see one area of work at a time.
- ◆ **In progress**: marked sessions never fade or get lost among the closed ones.
- 🗄️ **Archive**: clear out old sessions in one go; they keep their name and group.
- 📥 **Inbox** (optional): ask Claude to organize your sessions and groups, and undo it with one click.

**Follow your tasks**
- 📋 **Tasks panel**: shows a Markdown task list below your sessions, with open items counted per group.
- 🌳 **Trees panel**: see which conversations were opened from which, and what is still open in each.

<img src="media/screenshots/trees.png" width="397" alt="Trees panel: a conversation, the ones opened from it with their live state, and what is still open">

Every feature and setting is described in the [guide](GUIDE.md).

## Tasks

If you keep a Markdown task list in the workspace, set `sessionDesk.tasksFile` (for example `"TODO.md"`) to see it below your sessions. Each group also shows how many open items it has.

<img src="media/screenshots/tasks.png" width="397" alt="Tasks panel: a Markdown task list as an outline, with counts, urgent items and an overdue one in red">

```markdown
## Later
- [ ] **Site · fix the menu**
```

The [guide](GUIDE.md#tasks) explains how items are matched to groups.

## Feedback

Made by one person. If it helps you, [a short review](https://marketplace.visualstudio.com/items?itemName=lamimwork.session-desk&ssr=false#review-details) helps others find it.

Something broke, or you have an idea? [Open an issue](https://github.com/Lamimwork/session-desk/issues/new/choose); a line or two is enough. Both links are also in the "…" menu.

## Privacy

Everything stays on your machine. Session Desk only reads local files under `~/.claude`, stores its settings locally and makes **no network requests**. The optional [inbox](GUIDE.md#inbox), off by default, also keeps a readable copy of your session titles and groups in `~/.claude/session-desk`. "Send Feedback" and "Rate Session Desk" only open a page in your browser, when you click them.

## Credits

Session Desk started as a fork of [Claude Session Organizer](https://github.com/sssooonnnggg/claude-session-organizer) by sssooonnnggg (MIT), up to its version 0.7.6: the sidebar, pins, date groups, custom groups, colors, emoji, search and rename come from there. Live status, real names, unread replies, the open/closed split, fading, group colors and emoji, lazy loading and bulk archive were added here.

## License

[MIT](LICENSE)

import * as vscode from "vscode";
import { sessionLabel } from "./display";
import { formatRelative } from "./relativeTime";
import type { SessionMeta } from "./types";
import type { SessionStores } from "./sessionStores";
import { SessionsTreeProvider } from "./treeProvider";
import { staleSessions } from "./sessionsModel";
import { GROUP_COLORS } from "./decorations";
import { EMOJI_SECTIONS, emojisInUse } from "./emojiChoices";
import { groupInDesk, renameInDesks, withColor, withNewGroup } from "./desks";
import { knownTags, type Task } from "./tasksFile";
import { renameInAssignments, renameKey, renameInOrder, normalizePath, leafName, parentPath, allPaths, isWithin, SEP } from "./groupOrder";

/**
 * Pick an emoji from a searchable list (emojis already in use first), or type any other one.
 * Resolves to the emoji, "" to clear, or undefined when dismissed.
 */
export async function pickEmoji(title: string, current: string, inUse: string[]): Promise<string | undefined> {
  type Item = vscode.QuickPickItem & { value?: string };
  const keywords = new Map(EMOJI_SECTIONS.flatMap((s) => s.items.map((i) => [i.emoji, i.keywords] as const)));
  const row = (emoji: string): Item => ({
    label: emoji,
    description: [emoji === current ? "current" : "", keywords.get(emoji) ?? ""].filter(Boolean).join(" · "),
    value: emoji,
  });
  const sep = (label: string): Item => ({ label, kind: vscode.QuickPickItemKind.Separator });
  const base: Item[] = [
    ...(current ? [{ label: "$(close) Remove emoji", value: "" } as Item] : []),
    ...(inUse.length ? [sep("In use"), ...inUse.map(row)] : []),
    ...EMOJI_SECTIONS.flatMap((s) => [sep(s.title), ...s.items.filter((i) => !inUse.includes(i.emoji)).map((i) => row(i.emoji))]),
  ];
  return new Promise((resolve) => {
    const qp = vscode.window.createQuickPick<Item>();
    qp.title = title;
    qp.placeholder = "Search by name (e.g. urgent, bug, foto), or paste any emoji";
    qp.matchOnDescription = true;
    qp.items = base;
    // Text that is not a search word (an emoji pasted or typed with Win+.) can be used as is.
    qp.onDidChangeValue((value) => {
      const v = value.trim();
      qp.items = v && !/^[\p{L}\p{N}\s-]+$/u.test(v)
        ? [{ label: v, description: "use this", value: v, alwaysShow: true }, ...base]
        : base;
    });
    let picked: string | undefined;
    qp.onDidAccept(() => { picked = (qp.selectedItems[0] ?? qp.activeItems[0])?.value; qp.hide(); });
    qp.onDidHide(() => { qp.dispose(); resolve(picked); });
    qp.show();
  });
}

const OFFICIAL_OPEN = "claude-vscode.editor.open";
const OFFICIAL_NEW = "claude-vscode.newConversation";
const FEEDBACK_URL = "https://github.com/Lamimwork/session-desk/issues/new/choose";
const REVIEW_URL = "https://marketplace.visualstudio.com/items?itemName=lamimwork.session-desk&ssr=false#review-details";

/** Start a new Claude Code session via the official extension (with a fallback). */
export async function openNewSession(): Promise<void> {
  try {
    await vscode.commands.executeCommand(OFFICIAL_NEW);
  } catch {
    try {
      await vscode.commands.executeCommand(OFFICIAL_OPEN);
    } catch {
      void vscode.window.showErrorMessage(
        "Could not start a new session. Make sure the official Claude Code extension is installed and enabled.",
      );
    }
  }
}

/** Start a new Claude Code session with a prompt already typed in (the official command's 2nd argument). */
export async function openNewSessionWithPrompt(prompt: string): Promise<void> {
  try {
    await vscode.commands.executeCommand(OFFICIAL_OPEN, undefined, prompt, vscode.ViewColumn.Active);
  } catch {
    void vscode.window.showErrorMessage(
      "Could not start a new session. Make sure the official Claude Code extension is installed and enabled.",
    );
  }
}

/** Open a session by reusing the official Claude Code command. */
export async function openSession(sessionId: string): Promise<void> {
  try {
    await vscode.commands.executeCommand(OFFICIAL_OPEN, sessionId, undefined, vscode.ViewColumn.Active);
  } catch {
    void vscode.window.showErrorMessage(
      "Could not open the session. Make sure the official Claude Code extension is installed and enabled.",
    );
  }
}

export function registerCommands(
  context: vscode.ExtensionContext,
  stores: SessionStores,
  provider: SessionsTreeProvider,
  load: () => Promise<SessionMeta[]>,
  track: (sessionId: string) => void,
  isOpen: (sessionId: string) => boolean = () => false,
  onUnreadChange: () => void = () => {},
  keepUnread: (ids: string[]) => Promise<void> = async () => {},
  tasksSource: { tasks: () => Task[] | undefined; file: () => string | undefined } = { tasks: () => undefined, file: () => undefined },
): void {
  const { names } = stores;
  const refresh = () => provider.refresh();
  const markRead = async (ids: string[]) => {
    for (const id of ids) await stores.unread.remove(id);
    onUnreadChange();
    refresh();
  };
  /** The desk on screen takes in a group that did not exist before; one that did stays where it was. */
  const keepNewGroupInDesk = async (path: string, before: string[]) => {
    const desk = stores.desks.active();
    if (!desk) return;
    const next = withNewGroup(desk, path, before);
    if (next !== desk) await stores.desks.save(next);
    else if (!groupInDesk(desk, path)) {
      void vscode.window.setStatusBarMessage(`Moved to "${path}", which is not in the desk "${desk.name}"`, 5000);
    }
  };
  /** Move a group (and its subgroups) to a new path, asking first if that merges it into an existing group. */
  const moveGroup = async (from: string, to: string): Promise<boolean> => {
    if (to === "" || to === from) return false;
    if (isWithin(to, from)) {
      void vscode.window.showWarningMessage(`"${leafName(from)}" can't go inside itself or one of its subgroups.`);
      return false;
    }
    const before = allPaths(Object.values(stores.groups.all()));
    if (before.includes(to)) {
      const MERGE = "Merge";
      const ok = await vscode.window.showWarningMessage(
        `A group "${to}" already exists. Move the sessions and subgroups of "${from}" into it?`,
        { modal: true },
        MERGE,
      );
      if (ok !== MERGE) return false;
    }
    await stores.groups.replaceAll(renameInAssignments(stores.groups.all(), from, to));
    await stores.groupEmojis.replaceAll(renameKey(stores.groupEmojis.all(), from, to));
    await stores.groupColors.replaceAll(renameKey(stores.groupColors.all(), from, to));
    await stores.groupTags.replaceAll(renameKey(stores.groupTags.all(), from, to));
    await stores.groupOrder.set(renameInOrder(stores.groupOrder.list(), from, to));
    await stores.desks.replaceAll(renameInDesks(stores.desks.list(), from, to));
    await keepNewGroupInDesk(to, before);
    provider.renameGroupKey(from, to);
    refresh();
    return true;
  };
  const openAndTrack = async (id: string) => {
    await openSession(id);
    track(id);
    if (stores.unread.has(id)) await markRead([id]);
  };
  context.subscriptions.push(
    vscode.commands.registerCommand("sessionDesk.sessions.open", (sessionId: string) => openAndTrack(sessionId)),
    vscode.commands.registerCommand("sessionDesk.sessions.new", () => openNewSession()),
    vscode.commands.registerCommand("sessionDesk.sessions.refresh", () => refresh()),
    // Marking works on every selected row, so several sessions can be marked at once.
    vscode.commands.registerCommand("sessionDesk.sessions.markInProgress", async (node: { meta?: { sessionId: string } }, selected?: { meta?: { sessionId: string } }[]) => {
      const ids = (selected?.length ? selected : [node]).map((n) => n?.meta?.sessionId).filter((x): x is string => !!x);
      if (ids.length) { await stores.inProgress.addMany(ids); refresh(); }
    }),
    vscode.commands.registerCommand("sessionDesk.sessions.unmarkInProgress", async (node: { meta?: { sessionId: string } }, selected?: { meta?: { sessionId: string } }[]) => {
      const ids = (selected?.length ? selected : [node]).map((n) => n?.meta?.sessionId).filter((x): x is string => !!x);
      for (const id of ids) await stores.inProgress.remove(id);
      if (ids.length) refresh();
    }),
    vscode.commands.registerCommand("sessionDesk.sessions.rename", async (node: { meta?: { sessionId: string; title: string } }) => {
      if (!node?.meta) return;
      const current = names.get(node.meta.sessionId) ?? node.meta.title ?? "";
      const input = await vscode.window.showInputBox({ value: current, prompt: "Rename session (leave empty to reset)" });
      if (input === undefined) return;
      if (input.trim() === "") await names.clear(node.meta.sessionId);
      else await names.set(node.meta.sessionId, input);
      refresh();
    }),
    vscode.commands.registerCommand("sessionDesk.sessions.delete", async (node: { meta?: { sessionId: string; title: string; filePath: string } }) => {
      if (!node?.meta) return;
      const label = names.get(node.meta.sessionId) ?? node.meta.title ?? node.meta.sessionId;
      const pick = await vscode.window.showWarningMessage(
        `Delete session "${label}"? It will be moved to the trash.`,
        { modal: true },
        "Delete",
      );
      if (pick !== "Delete") return;
      try {
        await vscode.workspace.fs.delete(vscode.Uri.file(node.meta.filePath), { useTrash: true });
        await stores.inProgress.remove(node.meta.sessionId);
        await names.clear(node.meta.sessionId);
        await stores.emojis.clear(node.meta.sessionId);
        await stores.colors.clear(node.meta.sessionId);
        await stores.groups.clear(node.meta.sessionId);
        await stores.archive.remove(node.meta.sessionId);
        await stores.unread.remove(node.meta.sessionId);
      } catch (e) {
        void vscode.window.showErrorMessage(`Could not delete session: ${e instanceof Error ? e.message : String(e)}`);
      }
      refresh();
    }),
    vscode.commands.registerCommand("sessionDesk.sessions.copyId", async (node: { meta?: { sessionId: string } }) => {
      if (node?.meta) await vscode.env.clipboard.writeText(node.meta.sessionId);
    }),
    vscode.commands.registerCommand("sessionDesk.sessions.copyPath", async (node: { meta?: { filePath: string } }) => {
      if (node?.meta) await vscode.env.clipboard.writeText(node.meta.filePath);
    }),
    vscode.commands.registerCommand("sessionDesk.sessions.search", async () => {
      const sessions = await load();
      if (sessions.length === 0) {
        void vscode.window.showInformationMessage("No sessions to search.");
        return;
      }
      const items = sessions.map((sm) => ({
        label: sessionLabel(sm, stores),
        description: formatRelative(sm.mtimeMs, Date.now()),
        sessionId: sm.sessionId,
      }));
      const pick = await vscode.window.showQuickPick(items, { placeHolder: "Search sessions by name" });
      if (pick) await openAndTrack(pick.sessionId);
    }),
    vscode.commands.registerCommand("sessionDesk.sessions.setColor", async (node: { meta?: { sessionId: string } }) => {
      if (!node?.meta) return;
      const options = [
        { label: "🔴 Red", value: "🔴" },
        { label: "🟠 Orange", value: "🟠" },
        { label: "🟡 Yellow", value: "🟡" },
        { label: "🟢 Green", value: "🟢" },
        { label: "🔵 Blue", value: "🔵" },
        { label: "🟣 Purple", value: "🟣" },
        { label: "🟤 Brown", value: "🟤" },
        { label: "⚫ Black", value: "⚫" },
        { label: "⚪ White", value: "⚪" },
        { label: "🩷 Pink", value: "🩷" },
        { label: "🩵 Light Blue", value: "🩵" },
        { label: "🩶 Gray", value: "🩶" },
        { label: "None", value: "" },
      ];
      const pick = await vscode.window.showQuickPick(options, { placeHolder: "Set session color" });
      if (!pick) return;
      await stores.colors.set(node.meta.sessionId, pick.value);
      refresh();
    }),
    vscode.commands.registerCommand("sessionDesk.sessions.setEmoji", async (node: { meta?: { sessionId: string } }) => {
      if (!node?.meta) return;
      const current = stores.emojis.get(node.meta.sessionId) ?? "";
      const input = await pickEmoji("Set Emoji", current, emojisInUse([...Object.values(stores.emojis.all()), ...Object.values(stores.groupEmojis.all())]));
      if (input === undefined) return;
      await stores.emojis.set(node.meta.sessionId, input);
      refresh();
    }),
    vscode.commands.registerCommand("sessionDesk.sessions.setGroup", async (node: { meta?: { sessionId: string } }) => {
      if (!node?.meta) return;
      const id = node.meta.sessionId;
      const existing = allPaths(Object.values(stores.groups.all())).sort();
      type Pick = vscode.QuickPickItem & { action: "set" | "create" | "remove"; group?: string };
      const base: Pick[] = [
        ...existing.map((g): Pick => ({ label: g, action: "set", group: g })),
        { label: "$(add) Create new group…", action: "create" },
        ...(stores.groups.get(id) ? [{ label: "$(close) Remove from group", action: "remove" } as Pick] : []),
      ];
      // Typing a name that isn't an existing group offers to create it, so Enter
      // never closes the list silently or drops the session in a near-match.
      const choice = await new Promise<Pick | undefined>((resolve) => {
        const qp = vscode.window.createQuickPick<Pick>();
        qp.placeholder = "Pick a group, or type a new group name (Parent/Child for a subgroup)";
        qp.items = base;
        qp.onDidChangeValue((value) => {
          const name = normalizePath(value);
          const exact = existing.some((g) => g.toLowerCase() === name.toLowerCase());
          qp.items = name && !exact
            ? [{ label: `$(add) Create group "${name}"`, action: "set", group: name, alwaysShow: true }, ...base]
            : base;
        });
        let picked: Pick | undefined;
        qp.onDidAccept(() => { picked = qp.selectedItems[0] ?? qp.activeItems[0]; qp.hide(); });
        qp.onDidHide(() => { qp.dispose(); resolve(picked); });
        qp.show();
      });
      if (!choice) return;
      if (choice.action === "remove") {
        await stores.groups.clear(id);
      } else if (choice.action === "create") {
        const name = await vscode.window.showInputBox({ prompt: "New group name (Parent/Child for a subgroup)", ignoreFocusOut: true });
        if (name === undefined || normalizePath(name) === "") return;
        await stores.groups.set(id, normalizePath(name));
        await keepNewGroupInDesk(normalizePath(name), existing);
      } else if (choice.group) {
        await stores.groups.set(id, choice.group);
        await keepNewGroupInDesk(choice.group, existing);
      }
      refresh();
    }),
    vscode.commands.registerCommand("sessionDesk.sessions.archive", async (node: { meta?: { sessionId: string } }) => {
      if (node?.meta) { await stores.archive.add(node.meta.sessionId); refresh(); }
    }),
    vscode.commands.registerCommand("sessionDesk.sessions.unarchive", async (node: { meta?: { sessionId: string } }) => {
      if (node?.meta) { await stores.archive.remove(node.meta.sessionId); refresh(); }
    }),
    vscode.commands.registerCommand("sessionDesk.sessions.markRead", async (node: { meta?: { sessionId: string } }, all?: { meta?: { sessionId: string } }[]) => {
      const ids = (all ?? [node]).map((n) => n?.meta?.sessionId).filter((id): id is string => !!id);
      if (ids.length) await markRead(ids);
    }),
    vscode.commands.registerCommand("sessionDesk.sessions.markUnread", async (node: { meta?: { sessionId: string } }, all?: { meta?: { sessionId: string } }[]) => {
      const ids = (all ?? [node]).map((n) => n?.meta?.sessionId).filter((id): id is string => !!id);
      if (!ids.length) return;
      await keepUnread(ids);
      await stores.unread.addMany(ids);
      onUnreadChange();
      refresh();
    }),
    vscode.commands.registerCommand("sessionDesk.view.hideCounts", () =>
      vscode.workspace.getConfiguration("sessionDesk").update("showGroupCounts", false, vscode.ConfigurationTarget.Global)),
    vscode.commands.registerCommand("sessionDesk.view.showCounts", () =>
      vscode.workspace.getConfiguration("sessionDesk").update("showGroupCounts", true, vscode.ConfigurationTarget.Global)),
    vscode.commands.registerCommand("sessionDesk.view.hideClosed", () =>
      vscode.workspace.getConfiguration("sessionDesk").update("showClosed", false, vscode.ConfigurationTarget.Global)),
    vscode.commands.registerCommand("sessionDesk.view.showClosed", () =>
      vscode.workspace.getConfiguration("sessionDesk").update("showClosed", true, vscode.ConfigurationTarget.Global)),
    vscode.commands.registerCommand("sessionDesk.view.onlyUnread", () =>
      vscode.workspace.getConfiguration("sessionDesk").update("onlyUnread", true, vscode.ConfigurationTarget.Global)),
    vscode.commands.registerCommand("sessionDesk.view.allSessions", () =>
      vscode.workspace.getConfiguration("sessionDesk").update("onlyUnread", false, vscode.ConfigurationTarget.Global)),
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration("sessionDesk")) refresh(); }),
    vscode.commands.registerCommand("sessionDesk.sessions.markAllRead", async () => {
      // In a desk, only what it shows: the "unread elsewhere" stay for later.
      if (!stores.desks.active()) return markRead(stores.unread.list());
      await markRead((await provider.shownSessions()).map((x) => x.sessionId).filter((id) => stores.unread.has(id)));
    }),
    vscode.commands.registerCommand("sessionDesk.groups.setEmoji", async (node: { key?: string; label?: string }) => {
      if (!node?.key?.startsWith("group:") || !node.label) return;
      const current = stores.groupEmojis.get(node.label) ?? "";
      const input = await pickEmoji(`Emoji for group "${node.label}"`, current, emojisInUse([...Object.values(stores.groupEmojis.all()), ...Object.values(stores.emojis.all())]));
      if (input === undefined) return;
      await stores.groupEmojis.set(node.label, input);
      refresh();
    }),
    vscode.commands.registerCommand("sessionDesk.groups.setColor", async (node: { key?: string; label?: string }) => {
      if (!node?.key?.startsWith("group:") || !node.label) return;
      const pick = await vscode.window.showQuickPick(
        [...GROUP_COLORS, { label: "None", value: "" }],
        { placeHolder: `Color for group "${node.label}"${stores.desks.active() ? ` in the desk "${stores.desks.active()?.name}"` : ""}` },
      );
      if (!pick) return;
      // A desk keeps its own colors: a change made in it stays in it.
      const desk = stores.desks.active();
      if (desk) await stores.desks.save(withColor(desk, node.label, pick.value, stores.groupColors.all()));
      else await stores.groupColors.set(node.label, pick.value);
      refresh();
    }),
    vscode.commands.registerCommand("sessionDesk.groups.linkTasksTag", async (node: { key?: string; label?: string }) => {
      if (!node?.key?.startsWith("group:") || !node.label) return;
      const tasks = tasksSource.tasks();
      if (!tasks) {
        void vscode.window.showInformationMessage("Set \"sessionDesk.tasksFile\" to a Markdown task list first.");
        return;
      }
      const group = node.label;
      const linked = stores.groupTags.get(group);
      const today = vscode.workspace.getConfiguration("sessionDesk").get<string>("todayHeading", "Today");
      type Pick = vscode.QuickPickItem & { tag?: string };
      const options: Pick[] = [
        ...knownTags(tasks, today).map(({ tag, count }): Pick => ({
          label: tag,
          description: `${count} open${tag === linked ? " · linked" : ""}`,
          tag,
        })),
        ...(linked ? [{ label: "$(close) Unlink (use the group's own name)" } as Pick] : []),
      ];
      const pick = await vscode.window.showQuickPick(options, {
        placeHolder: `Tag of the tasks file that "${leafName(group)}" stands for`,
        matchOnDescription: false,
      });
      if (!pick) return;
      if (pick.tag) await stores.groupTags.set(group, pick.tag);
      else await stores.groupTags.clear(group);
      refresh();
    }),
    vscode.commands.registerCommand("sessionDesk.tasks.open", async (arg?: unknown) => {
      const file = tasksSource.file();
      if (!file) {
        void vscode.window.showInformationMessage("Set \"sessionDesk.tasksFile\" to a Markdown task list first.");
        return;
      }
      // A number is a line to open the file at; from a menu the argument is a tree node, or nothing.
      const line = typeof arg === "number" ? arg : undefined;
      try {
        const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
        await vscode.window.showTextDocument(doc, line === undefined ? {} : { selection: new vscode.Range(line, 0, line, 0) });
      } catch (e) {
        void vscode.window.showErrorMessage(`Could not open the tasks file: ${e instanceof Error ? e.message : String(e)}`);
      }
    }),
    vscode.commands.registerCommand("sessionDesk.feedback.send", () => vscode.env.openExternal(vscode.Uri.parse(FEEDBACK_URL))),
    vscode.commands.registerCommand("sessionDesk.feedback.rate", () => vscode.env.openExternal(vscode.Uri.parse(REVIEW_URL))),
    vscode.commands.registerCommand("sessionDesk.groups.rename", async (node: { key?: string; label?: string }) => {
      if (!node?.key?.startsWith("group:") || !node.label) return;
      const from = node.label;
      const input = await vscode.window.showInputBox({
        value: leafName(from),
        prompt: `Rename group "${leafName(from)}"`,
        ignoreFocusOut: true,
        validateInput: (v) => (normalizePath(v) === "" ? "The group needs a name" : undefined),
      });
      if (input === undefined) return;
      const parent = parentPath(from);
      const name = normalizePath(input);
      if (name === "") return;
      await moveGroup(from, parent ? `${parent}${SEP}${name}` : name);
    }),
    vscode.commands.registerCommand("sessionDesk.groups.newSubgroup", async (node: { key?: string; label?: string }) => {
      if (!node?.key?.startsWith("group:") || !node.label) return;
      const parent = node.label;
      const input = await vscode.window.showInputBox({
        prompt: `New subgroup inside "${leafName(parent)}"`,
        ignoreFocusOut: true,
        validateInput: (v) => (normalizePath(v) === "" ? "The subgroup needs a name" : undefined),
      });
      if (input === undefined || normalizePath(input) === "") return;
      const path = `${parent}${SEP}${normalizePath(input)}`;
      // A group shows up once it holds a session, so pick the sessions that go in it.
      const sessions = (await load()).filter((x) => !stores.archive.has(x.sessionId));
      const items = sessions
        .map((sm) => ({
          label: sessionLabel(sm, stores),
          description: stores.groups.get(sm.sessionId) ?? "",
          sessionId: sm.sessionId,
          inParent: stores.groups.get(sm.sessionId) === parent,
        }))
        .sort((a, b) => Number(b.inParent) - Number(a.inParent));
      const picks = await vscode.window.showQuickPick(items, {
        canPickMany: true,
        placeHolder: `Sessions to move into "${leafName(path)}" (the subgroup appears once it has a session)`,
        ignoreFocusOut: true,
      });
      if (!picks || picks.length === 0) return;
      for (const pick of picks) await stores.groups.set(pick.sessionId, path);
      provider.setGroupExpanded(`group:${parent}`, true);
      refresh();
    }),
    vscode.commands.registerCommand("sessionDesk.groups.moveInto", async (node: { key?: string; label?: string }) => {
      if (!node?.key?.startsWith("group:") || !node.label) return;
      const from = node.label;
      const TOP = ""; // no group path is empty
      const targets = allPaths(Object.values(stores.groups.all()))
        .filter((p) => !isWithin(p, from) && p !== parentPath(from))
        .sort()
        .map((p) => ({ label: `$(folder) ${p}`, target: p }));
      const options = [
        ...(parentPath(from) ? [{ label: "$(arrow-up) Top level (no parent group)", target: TOP }] : []),
        ...targets,
      ];
      if (options.length === 0) {
        void vscode.window.showInformationMessage("There is no other group to move it into.");
        return;
      }
      const pick = await vscode.window.showQuickPick(options, { placeHolder: `Move "${leafName(from)}" into…` });
      if (!pick) return;
      const to = pick.target === TOP ? leafName(from) : `${pick.target}${SEP}${leafName(from)}`;
      if (await moveGroup(from, to) && pick.target !== TOP) provider.setGroupExpanded(`group:${pick.target}`, true);
    }),
    vscode.commands.registerCommand("sessionDesk.groups.newSession", async (node: { key?: string; label?: string }) => {
      if (!node?.key?.startsWith("group:") || !node.label) return;
      const template = vscode.workspace.getConfiguration("sessionDesk").get<string>("groupSessionPrompt", "/rename {group}");
      await openNewSessionWithPrompt(template.split("{group}").join(leafName(node.label)));
    }),
    vscode.commands.registerCommand("sessionDesk.groups.moveUp", async (node: { key?: string; label?: string }) => {
      if (!node?.key?.startsWith("group:") || !node.label) return;
      await provider.moveGroup(node.label, -1);
    }),
    vscode.commands.registerCommand("sessionDesk.groups.moveDown", async (node: { key?: string; label?: string }) => {
      if (!node?.key?.startsWith("group:") || !node.label) return;
      await provider.moveGroup(node.label, 1);
    }),
    vscode.commands.registerCommand("sessionDesk.sessions.archiveOld", async () => {
      const CUSTOM = "Custom…";
      const pick = await vscode.window.showQuickPick(
        [
          { label: "7 days", days: 7 },
          { label: "14 days", days: 14 },
          { label: "30 days", days: 30 },
          { label: "60 days", days: 60 },
          { label: CUSTOM, days: 0 },
        ],
        { placeHolder: "Archive sessions not used for more than…" },
      );
      if (!pick) return;
      let days = pick.days;
      if (pick.label === CUSTOM) {
        const input = await vscode.window.showInputBox({
          prompt: "Archive sessions not used for more than how many days?",
          validateInput: (v) => (/^\d+$/.test(v.trim()) && Number(v) > 0 ? undefined : "Enter a whole number of days"),
        });
        if (input === undefined) return;
        days = Number(input.trim());
      }
      const stale = staleSessions(
        await provider.shownSessions(), days, Date.now(), isOpen,
        new Set(stores.inProgress.list()), new Set(stores.archive.list()),
      );
      const desk = stores.desks.active();
      const inDesk = desk ? ` in the desk "${desk.name}"` : "";
      if (stale.length === 0) {
        void vscode.window.showInformationMessage(`No sessions unused for more than ${days} days${inDesk}.`);
        return;
      }
      const ARCHIVE = "Archive";
      const confirm = await vscode.window.showWarningMessage(
        `Archive ${stale.length} session${stale.length === 1 ? "" : "s"} not used for more than ${days} days${inDesk}? ` +
          "Open sessions and sessions in progress are kept. Archived sessions keep their group and can be unarchived.",
        { modal: true },
        ARCHIVE,
      );
      if (confirm !== ARCHIVE) return;
      await stores.archive.addMany(stale.map((x) => x.sessionId));
      refresh();
    }),
  );
}

import * as vscode from "vscode";
import * as os from "node:os";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { encodeProjectDir } from "./pathEncoder";
import { listSessions, TitleCache } from "./sessionScanner";
import { NameStore } from "./nameStore";
import { EmojiStore, ColorStore, GroupStore, ArchiveStore, UnreadStore, InProgressStore, GroupEmojiStore, GroupColorStore, GroupOrderStore, GroupTagStore } from "./sessionStores";
import type { SessionStores } from "./sessionStores";
import { SessionsTreeProvider } from "./treeProvider";
import { registerCommands, pickEmoji } from "./commands";
import { registerDeskCommands } from "./deskCommands";
import { DeskStore, deskLabel, viewNote } from "./desks";
import { emojisInUse } from "./emojiChoices";
import { registerTabSync } from "./tabSync";
import { readLiveStatuses, statusKey, type LiveStatus } from "./liveStatus";
import { finishedTurns, readOnScreen, sessionForTabLabel } from "./unread";
import { SessionDecorations } from "./decorations";
import { importLegacyState } from "./importState";
import { parseTasks, type Task } from "./tasksFile";
import { parseOutline, type OutlineSection } from "./tasksOutline";
import { TasksPanel } from "./tasksPanel";
import { registerTrees } from "./treesView";
import { registerInbox } from "./inboxHost";

/** How often to re-check the live registry, so sessions whose process died drop out. */
const LIVE_POLL_MS = 5_000;
/** Transcripts are written continuously while a session works; batch the refreshes. */
const REFRESH_DEBOUNCE_MS = 1_000;
/** Re-check the idle fade this often, since it depends on the clock alone. */
const FADE_TICK_MS = 30_000;

function projectsDirFor(workspacePath: string): string {
  return path.join(os.homedir(), ".claude", "projects", encodeProjectDir(workspacePath));
}

export function activate(context: vscode.ExtensionContext): void {
  const folder = vscode.workspace.workspaceFolders?.[0];
  const dir = folder ? projectsDirFor(folder.uri.fsPath) : undefined;

  const stores: SessionStores = {
    inProgress: new InProgressStore(context.globalState),
    names: new NameStore(context.globalState),
    emojis: new EmojiStore(context.globalState),
    colors: new ColorStore(context.globalState),
    groups: new GroupStore(context.globalState),
    archive: new ArchiveStore(context.globalState),
    unread: new UnreadStore(context.globalState),
    groupEmojis: new GroupEmojiStore(context.globalState),
    groupColors: new GroupColorStore(context.globalState),
    groupOrder: new GroupOrderStore(context.globalState),
    groupTags: new GroupTagStore(context.globalState),
    desks: new DeskStore(context.globalState, context.workspaceState),
  };
  const load = () => (dir ? listSessions(dir) : Promise.resolve([]));
  const titles = new TitleCache();
  const loadWithTitles = async () => titles.fill(await load());
  let liveStatuses: Map<string, LiveStatus> | undefined;
  // The tasks file (optional): a Markdown task list whose open items are counted per group.
  let tasks: Task[] | undefined;
  let tasksFile: string | undefined;
  const provider = new SessionsTreeProvider(load, stores, undefined, () => liveStatuses, titles, () => tasks);

  const treeView = vscode.window.createTreeView("sessionDesk.sessions", {
    treeDataProvider: provider,
    dragAndDropController: provider,
    canSelectMany: true,
  });
  const expansionKey = (n: { kind: string; key?: string }) => (n.kind === "group" ? n.key : undefined);
  treeView.onDidExpandElement((e) => { const k = expansionKey(e.element); if (k) provider.setGroupExpanded(k, true); });
  treeView.onDidCollapseElement((e) => { const k = expansionKey(e.element); if (k) provider.setGroupExpanded(k, false); });
  context.subscriptions.push(treeView);
  // A note next to the view's title: the desk on screen, what it leaves out, and the unread filter.
  let unreadElsewhere = 0;
  const showFilter = () => {
    const desk = stores.desks.active();
    treeView.description = viewNote(
      desk && deskLabel(desk, (g) => stores.groupEmojis.get(g)),
      unreadElsewhere,
      vscode.workspace.getConfiguration("sessionDesk").get<boolean>("onlyUnread", false),
    );
  };
  context.subscriptions.push(provider.onDidDraw((elsewhere) => { unreadElsewhere = elsewhere; showFilter(); }));
  showFilter();
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration("sessionDesk.onlyUnread")) showFilter();
  }));
  void importLegacyState(context).then((done) => { if (done) provider.refresh(); }, () => undefined);

  // Label colors and the unread badge are drawn by a decoration provider.
  const decorations = new SessionDecorations(stores, () => liveStatuses, undefined, (g) => !provider.isGroupExpanded(g));
  const fadeTick = setInterval(() => decorations.refresh(), FADE_TICK_MS);
  context.subscriptions.push(
    vscode.window.registerFileDecorationProvider(decorations),
    provider.onDidChangeTreeData(() => decorations.refresh()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("sessionDesk.fadeIdleAfterMinutes")) decorations.refresh();
    }),
    { dispose: () => clearInterval(fadeTick) },
  );

  const tabSync = registerTabSync(context);

  /** Of the given sessions, those of this workspace that are on screen right now. */
  const onScreen = async (ids: string[]): Promise<Set<string>> => {
    if (ids.length === 0 || !vscode.window.state.focused) return new Set();
    const wanted = new Set(ids);
    const candidates = await titles.fill((await load()).filter((s) => wanted.has(s.sessionId)));
    return new Set(tabSync.visibleSessions((label) => sessionForTabLabel(label, candidates))
      .filter((id) => wanted.has(id)));
  };
  /** Sessions marked unread by hand while on screen: not read again until they leave it. */
  const keptUnread = new Set<string>();
  const keepUnread = async (ids: string[]) => {
    for (const id of await onScreen(ids)) keptUnread.add(id);
  };
  /** A reply counts as read once its session is on screen. */
  const markVisibleRead = async () => {
    // Nothing is on screen for the user while the window is in the background.
    if (!vscode.window.state.focused) return;
    const read = readOnScreen(await onScreen(stores.unread.list()), keptUnread);
    if (read.length === 0) return;
    for (const id of read) await stores.unread.remove(id);
    renderStatus();
    provider.refresh();
  };
  context.subscriptions.push(
    vscode.window.tabGroups.onDidChangeTabs(() => void markVisibleRead()),
    vscode.window.tabGroups.onDidChangeTabGroups(() => void markVisibleRead()),
    vscode.window.onDidChangeWindowState((e) => { if (e.focused) void markVisibleRead(); }),
  );
  registerCommands(context, stores, provider, loadWithTitles, tabSync.track, (id) => liveStatuses?.has(id) ?? false,
    () => renderStatus(), keepUnread, { tasks: () => tasks, file: () => tasksFile });

  // The Tasks panel shows the whole file as an outline, next to the sessions.
  const tasksPanel = new TasksPanel(context.workspaceState, () => tasksFile);
  context.subscriptions.push(vscode.window.registerWebviewViewProvider("sessionDesk.tasks", tasksPanel));

  const readTasks = async () => {
    const file = tasksFile;
    let next: Task[] | undefined;
    let outline: OutlineSection | undefined;
    let error: string | undefined;
    if (file) {
      const heading = vscode.workspace.getConfiguration("sessionDesk").get<string>("todayHeading", "Today");
      try {
        const text = await fs.readFile(file, "utf8");
        next = parseTasks(text, heading);
        outline = parseOutline(text, heading);
      } catch {
        next = undefined;
        error = `Could not read ${file}.`;
      }
    }
    if (file !== tasksFile) return; // the setting changed while reading
    tasks = next;
    provider.refresh();
    tasksPanel.update(outline, error);
  };
  let tasksWatcher: vscode.Disposable | undefined;
  let tasksPending: ReturnType<typeof setTimeout> | undefined;
  const tasksSetting = () => vscode.workspace.getConfiguration("sessionDesk").get<string>("tasksFile", "").trim();
  const watchTasks = () => {
    tasksWatcher?.dispose();
    tasksWatcher = undefined;
    // A desk may have its own tasks file, or none ("").
    const setting = stores.desks.active()?.tasksFile ?? tasksSetting();
    tasksFile = !setting ? undefined
      : path.isAbsolute(setting) ? setting
        : folder ? path.join(folder.uri.fsPath, setting) : undefined;
    void vscode.commands.executeCommand("setContext", "sessionDesk.hasTasksFile", tasksFile !== undefined);
    if (tasksFile) {
      const watcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(vscode.Uri.file(path.dirname(tasksFile)), path.basename(tasksFile)),
      );
      const soon = () => {
        if (tasksPending) clearTimeout(tasksPending);
        tasksPending = setTimeout(() => { tasksPending = undefined; void readTasks(); }, REFRESH_DEBOUNCE_MS);
      };
      watcher.onDidCreate(soon);
      watcher.onDidChange(soon);
      watcher.onDidDelete(soon);
      tasksWatcher = watcher;
    }
    void readTasks();
  };
  watchTasks();
  registerDeskCommands(context, stores, provider, {
    onChange: watchTasks,
    defaultTasksFile: tasksSetting,
    folder: () => folder?.uri.fsPath,
    pickEmoji: (title, current) => pickEmoji(title, current,
      emojisInUse([...Object.values(stores.groupEmojis.all()), ...Object.values(stores.emojis.all())])),
  });
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("sessionDesk.tasksFile") || e.affectsConfiguration("sessionDesk.todayHeading")) watchTasks();
    }),
    { dispose: () => { tasksWatcher?.dispose(); if (tasksPending) clearTimeout(tasksPending); } },
  );

  registerInbox(context, provider, watchTasks);
  registerTrees(context, stores, provider, load, () => liveStatuses, folder?.uri.fsPath);

  if (dir) {
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(dir, "*.jsonl"),
    );
    let pending: ReturnType<typeof setTimeout> | undefined;
    const refreshSoon = () => {
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => { pending = undefined; provider.refresh(); }, REFRESH_DEBOUNCE_MS);
    };
    watcher.onDidCreate(refreshSoon);
    watcher.onDidChange(refreshSoon);
    watcher.onDidDelete(refreshSoon);
    context.subscriptions.push(watcher, { dispose: () => { if (pending) clearTimeout(pending); } });
  }

  // Live state (working / needs you / idle) from the registry Claude Code keeps
  // in ~/.claude/sessions. Counted across all workspaces in the status bar.
  const sessionsDir = path.join(os.homedir(), ".claude", "sessions");
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 0);
  statusBar.command = "workbench.view.extension.sessionDesk";
  context.subscriptions.push(statusBar);

  function renderStatus(): void {
    const states = [...(liveStatuses?.values() ?? [])].map((s) => s.state);
    const working = states.filter((s) => s === "working").length;
    const waiting = states.filter((s) => s === "waiting").length;
    const unread = stores.unread.list().length;
    const parts: string[] = [];
    if (working) parts.push(`$(loading~spin) ${working} working`);
    if (waiting) parts.push(`$(bell-dot) ${waiting} need${waiting === 1 ? "s" : ""} you`);
    if (unread) parts.push(`$(circle-filled) ${unread} unread`);
    if (parts.length) {
      statusBar.text = parts.join("  ");
      statusBar.tooltip = "Claude sessions — click to open Session Desk";
      statusBar.show();
    } else {
      statusBar.hide();
    }
  }

  let lastKey = "";
  const updateLive = async () => {
    const next = await readLiveStatuses(sessionsDir);
    const key = statusKey(next);
    if (key === lastKey) return;
    lastKey = key;
    const prev = liveStatuses;
    liveStatuses = next;
    // A session that stopped working has a reply waiting, unless it is on screen.
    const finished = finishedTurns(prev, next);
    if (finished.length > 0) {
      const mine = new Set((await load()).map((s) => s.sessionId));
      const seen = await onScreen(finished);
      await stores.unread.addMany(finished.filter((id) => mine.has(id) && !seen.has(id)));
    }
    renderStatus();
    provider.refresh();
  };
  void updateLive();
  const liveWatcher = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(vscode.Uri.file(sessionsDir), "*.json"),
  );
  liveWatcher.onDidCreate(() => void updateLive());
  liveWatcher.onDidChange(() => void updateLive());
  liveWatcher.onDidDelete(() => void updateLive());
  const poll = setInterval(() => void updateLive(), LIVE_POLL_MS);
  context.subscriptions.push(liveWatcher, { dispose: () => clearInterval(poll) });
}

export function deactivate(): void {}

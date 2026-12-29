import * as vscode from "vscode";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { GROUP_COLORS } from "./decorations";
import { Inbox, writeWhole, type InboxResult } from "./inbox";
import { readState } from "./organize";
import { SETTLE_MS } from "./safeWrite";
import { buildSnapshot, listAllSessions, type SnapshotSession } from "./snapshot";
import { TitleScanner } from "./titleScan";
import type { SessionsTreeProvider } from "./treeProvider";

/** File watchers can miss a change; the folders are also looked at this often. */
const POLL_MS = 5_000;
/** A change made in the list reaches the copy this soon. */
const COPY_SOON_MS = 1_000;
/** Transcripts change all the time while a session works, so dates and titles follow at this pace. */
const COPY_EVERY_MS = 60_000;

/** The inbox: a readable copy of the state, and the requests Claude leaves to change it. Off unless the setting is on. */
export function registerInbox(context: vscode.ExtensionContext, provider: SessionsTreeProvider, onDesksChange: () => void): void {
  const root = path.join(os.homedir(), ".claude", "session-desk");
  const projects = path.join(os.homedir(), ".claude", "projects");
  const inbox = new Inbox({
    root,
    memento: context.globalState,
    colors: GROUP_COLORS,
    sessionIds: async () => new Set((await listAllSessions(projects)).map((s) => s.sessionId)),
  });
  const titles = new TitleScanner();
  let running: vscode.Disposable | undefined;

  const start = async (): Promise<vscode.Disposable> => {
    await inbox.prepare();
    let stopped = false;

    // ---- the readable copy ----
    const file = path.join(root, "state.json");
    let copying = false;
    let copiedState = "";
    let copyTimer: ReturnType<typeof setTimeout> | undefined;
    const copy = async () => {
      if (copying || stopped) return;
      copying = true;
      try {
        const state = readState(context.globalState);
        const old = await fs.readFile(file, "utf8").catch(() => "");
        try {
          for (const s of (JSON.parse(old) as { sessions: SnapshotSession[] }).sessions) titles.seed(s.id, Date.parse(s.lastUsed), s.ownTitle ?? s.title);
        } catch { /* no copy yet */ }
        const data = await buildSnapshot(state, await listAllSessions(projects), (s) => titles.title(s), GROUP_COLORS);
        const text = JSON.stringify(data, null, 1) + "\n";
        // Every window keeps the copy; the first one to notice a change writes it.
        if (text !== old && !stopped) await writeWhole(file, text);
        copiedState = JSON.stringify(state);
      } catch { /* the folder is busy: the next round tries again */ }
      finally { copying = false; }
    };
    const copySoon = () => {
      if (copyTimer || JSON.stringify(readState(context.globalState)) === copiedState) return;
      copyTimer = setTimeout(() => { copyTimer = undefined; void copy(); }, COPY_SOON_MS);
    };

    // ---- results: every window redraws, whichever applied the request ----
    const results = path.join(root, "results");
    const listResults = async () => (await fs.readdir(results).catch(() => [] as string[])).filter((n) => n.endsWith(".json"));
    const seen = new Set(await listResults());
    const redraw = async () => {
      const fresh = (await listResults()).filter((n) => !seen.has(n));
      if (fresh.length === 0) return;
      for (const n of fresh) seen.add(n);
      // The state reaches the other windows as an echo, a moment after the result.
      await new Promise((r) => setTimeout(r, SETTLE_MS));
      for (const n of fresh) {
        const result = await fs.readFile(path.join(results, n), "utf8").then((t) => JSON.parse(t) as InboxResult, () => undefined);
        for (const { from, to } of result?.renames ?? []) provider.renameGroupKey(from, to);
      }
      onDesksChange();
      provider.refresh();
    };

    // ---- requests ----
    let working = false;
    const look = async () => {
      if (working || stopped) return;
      working = true;
      try {
        for (const result of await inbox.process()) announce(result);
        await redraw();
        copySoon();
      } catch (e) {
        console.error("Session Desk inbox:", e);
      } finally { working = false; }
    };
    const watch = (dir: string) => {
      const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(path.join(root, dir)), "*.json"));
      w.onDidCreate(() => void look());
      w.onDidChange(() => void look());
      return w;
    };
    const poll = setInterval(() => void look(), POLL_MS);
    const slow = setInterval(() => void copy(), COPY_EVERY_MS);
    const parts = [watch("inbox"), watch("results"), provider.onDidChangeTreeData(copySoon)];
    void look();
    return {
      dispose: () => {
        stopped = true;
        clearInterval(poll);
        clearInterval(slow);
        if (copyTimer) clearTimeout(copyTimer);
        for (const p of parts) p.dispose();
      },
    };
  };

  const openResult = (id: string) =>
    vscode.window.showTextDocument(vscode.Uri.file(path.join(root, "results", `${id}.json`)));

  /** Tell what a request did, in the window that applied it. Not awaited: the inbox goes on meanwhile. */
  const announce = (result: InboxResult) => {
    const DETAILS = "Details";
    const UNDO = "Undo";
    if (result.status !== "applied") {
      const why = result.errors?.[0]?.message ?? "";
      void vscode.window.showWarningMessage(
        `Session Desk: ${result.status === "rejected" ? "a request was refused and nothing changed" : "a request failed"}. ${why}`, DETAILS,
      ).then((pick) => { if (pick) void openResult(result.id); });
      return;
    }
    const lines = result.summary;
    const what = lines.slice(0, 3).join(" · ") + (lines.length > 3 ? ` · and ${lines.length - 3} more` : "");
    const left = result.skipped?.length ? ` (${result.skipped.length} changed since then, left as they are)` : "";
    void vscode.window.showInformationMessage(
      `Session Desk: ${what}${left}`, ...(result.undid || result.changed === 0 ? [DETAILS] : [UNDO, DETAILS]),
    ).then((pick) => {
      if (pick === UNDO) void inbox.requestUndo(result.id);
      else if (pick === DETAILS) void openResult(result.id);
    });
  };

  // Turning the setting on and off quickly must not leave two of them running.
  let turn: Promise<void> = Promise.resolve();
  const sync = () => {
    turn = turn.then(async () => {
      const on = vscode.workspace.getConfiguration("sessionDesk").get<boolean>("inbox", false);
      if (on && !running) running = await start();
      else if (!on && running) { running.dispose(); running = undefined; }
    }).catch((e) => { console.error("Session Desk inbox:", e); });
  };
  sync();
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration("sessionDesk.inbox")) sync(); }),
    { dispose: () => running?.dispose() },
    vscode.commands.registerCommand("sessionDesk.inbox.undo", async () => {
      const items = (await inbox.undoable()).map((r) => ({
        label: r.note || r.summary[0] || r.id,
        description: new Date(r.at).toLocaleString(),
        detail: r.summary.join(" · "),
        id: r.id,
      }));
      if (items.length === 0) {
        void vscode.window.showInformationMessage("There is no inbox request to undo.");
        return;
      }
      const pick = await vscode.window.showQuickPick(items, { placeHolder: "Request to undo (what you changed since then stays)" });
      if (pick) await inbox.requestUndo(pick.id);
    }),
  );
}

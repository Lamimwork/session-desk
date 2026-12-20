import * as vscode from "vscode";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { escapeHtml, outlineHtml, type OutlineSection } from "./tasksOutline";

const COLLAPSED_KEY = "sessionDesk.tasksPanel.collapsed";

/**
 * The Tasks panel: the tasks file as a folding outline in the sidebar, read only.
 * A webview, so long items wrap instead of being cut at the panel's edge.
 */
export class TasksPanel implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private outline?: OutlineSection;
  private error?: string;

  constructor(
    private readonly state: vscode.Memento,
    private readonly file: () => string | undefined,
  ) {}

  /** New content: the parsed file, or the reason it could not be read. */
  update(outline: OutlineSection | undefined, error?: string): void {
    this.outline = outline;
    this.error = error;
    this.render();
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = { enableScripts: true };
    view.webview.html = this.shell();
    view.webview.onDidReceiveMessage((msg) => void this.onMessage(msg));
    view.onDidChangeVisibility(() => { if (view.visible) this.render(); });
    view.onDidDispose(() => { if (this.view === view) this.view = undefined; });
  }

  private collapsed(): Set<string> {
    return new Set(this.state.get<string[]>(COLLAPSED_KEY, []));
  }

  private render(): void {
    const view = this.view;
    if (!view) return;
    const total = this.outline?.open ?? 0;
    view.badge = total ? { value: total, tooltip: `${total} open item${total === 1 ? "" : "s"}` } : undefined;
    const html = this.error ? `<p class="empty">${escapeHtml(this.error)}</p>`
      : this.outline ? outlineHtml(this.outline, this.collapsed()) : `<p class="empty">Reading…</p>`;
    void view.webview.postMessage({ type: "render", html });
  }

  private async onMessage(msg: { type?: string; line?: number; id?: string; open?: boolean; href?: string; path?: string }): Promise<void> {
    switch (msg.type) {
      case "ready":
        this.render();
        return;
      case "toggle": {
        if (typeof msg.id !== "string") return;
        const set = this.collapsed();
        if (msg.open) set.delete(msg.id); else set.add(msg.id);
        await this.state.update(COLLAPSED_KEY, [...set]);
        return;
      }
      case "openLine":
        if (typeof msg.line === "number") await vscode.commands.executeCommand("sessionDesk.tasks.open", msg.line);
        return;
      case "openLink":
        if (typeof msg.href !== "string") return;
        if (/^https?:\/\//.test(msg.href)) { await vscode.env.openExternal(vscode.Uri.parse(msg.href)); return; }
        await this.openPath(msg.href);
        return;
      case "openPath":
        if (typeof msg.path === "string") await this.openPath(msg.path);
        return;
    }
  }

  /** Open a path named in an item: a file in the editor, a folder in the Explorer. Paths that do not exist are ignored. */
  private async openPath(name: string): Promise<void> {
    const file = this.file();
    const roots = [
      ...(file ? [path.dirname(file)] : []),
      ...(vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath),
    ];
    const clean = name.replace(/[#?].*$/, "");
    const candidates = path.isAbsolute(clean) ? [clean] : roots.map((r) => path.join(r, clean));
    for (const candidate of candidates) {
      try {
        const stat = await fs.stat(candidate);
        const uri = vscode.Uri.file(candidate);
        if (stat.isDirectory()) await vscode.commands.executeCommand("revealInExplorer", uri);
        else await vscode.window.showTextDocument(uri, { preview: true });
        return;
      } catch { /* try the next root */ }
    }
    void vscode.window.setStatusBarMessage(`Not found: ${name}`, 3000);
  }

  private shell(): string {
    const nonce = Array.from({ length: 24 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
    return `<!DOCTYPE html>
<html><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
  body { padding: 0 8px 12px 4px; font-size: var(--vscode-font-size); color: var(--vscode-foreground); line-height: 1.35; }
  .empty { color: var(--vscode-descriptionForeground); padding: 4px 8px; }
  .head { display: flex; align-items: baseline; gap: 4px; cursor: pointer; padding: 3px 0; user-select: none; }
  .head:hover { background: var(--vscode-list-hoverBackground); }
  .chevron::before { content: "▾"; display: inline-block; width: 12px; color: var(--vscode-icon-foreground); }
  section.closed > .head .chevron::before { content: "▸"; }
  section.closed > .body { display: none; }
  .title { flex: 1; font-weight: 700; }
  /* Headings read as headings: a band for "##", the accent color for "###", plain-weight items below. */
  .level-2 { margin-top: 10px; }
  .level-2 > .head { padding: 4px; background: var(--vscode-sideBarSectionHeader-background, rgba(128,128,128,0.18)); border-top: 1px solid var(--vscode-sideBarSectionHeader-border, rgba(128,128,128,0.35)); border-radius: 2px; }
  .level-2 > .head .title { text-transform: uppercase; font-size: 0.82em; letter-spacing: 0.06em; color: var(--vscode-sideBarSectionHeader-foreground, var(--vscode-foreground)); }
  .level-3, .level-4 { margin-top: 4px; }
  .level-3 > .head, .level-4 > .head { padding-left: 10px; }
  .level-3 > .head .title, .level-4 > .head .title { color: var(--vscode-textLink-foreground); }
  .level-3 .item, .level-4 .item { padding-left: calc(22px + var(--depth) * 14px); }
  .count { color: var(--vscode-descriptionForeground); font-size: 0.9em; white-space: nowrap; }
  .item { display: flex; gap: 6px; padding: 3px 0 3px calc(12px + var(--depth) * 14px); border-radius: 3px; }
  .item:hover { background: var(--vscode-list-hoverBackground); }
  .item.has-rest { cursor: pointer; }
  .box { color: var(--vscode-descriptionForeground); }
  .text { min-width: 0; flex: 1; overflow-wrap: anywhere; }
  .lead, .lead strong { font-weight: 400; }
  .rest { color: var(--vscode-descriptionForeground); font-size: 0.92em; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; }
  .item.expanded .rest { -webkit-line-clamp: unset; display: block; }
  .item.overdue .lead { color: var(--vscode-errorForeground); }
  code { font-family: var(--vscode-editor-font-family); font-size: 0.9em; background: var(--vscode-textCodeBlock-background); padding: 0 3px; border-radius: 3px; }
  code.path, a { color: var(--vscode-textLink-foreground); cursor: pointer; text-decoration: none; }
  code.path:hover, a:hover { text-decoration: underline; }
</style></head>
<body><div id="root"><p class="empty">Reading…</p></div>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const root = document.getElementById("root");
  window.addEventListener("message", (e) => { if (e.data.type === "render") root.innerHTML = e.data.html; });
  root.addEventListener("click", (e) => {
    const link = e.target.closest("a[data-href]");
    if (link) { e.stopPropagation(); vscode.postMessage({ type: "openLink", href: link.dataset.href }); return; }
    const p = e.target.closest("code[data-path]");
    if (p) { e.stopPropagation(); vscode.postMessage({ type: "openPath", path: p.dataset.path }); return; }
    const head = e.target.closest(".head");
    if (head) {
      const section = head.parentElement;
      section.classList.toggle("closed");
      vscode.postMessage({ type: "toggle", id: section.dataset.id, open: !section.classList.contains("closed") });
      return;
    }
    const item = e.target.closest(".item.has-rest");
    if (item && !window.getSelection().toString()) item.classList.toggle("expanded");
  });
  root.addEventListener("dblclick", (e) => {
    const target = e.target.closest(".item");
    if (target) { window.getSelection().removeAllRanges(); vscode.postMessage({ type: "openLine", line: Number(target.dataset.line) }); }
  });
  vscode.postMessage({ type: "ready" });
</script></body></html>`;
  }
}

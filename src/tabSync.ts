import * as vscode from "vscode";

export interface TabSync {
  /** Map the currently active Claude tab to the session we just opened. */
  track(sessionId: string): void;
  /**
   * Sessions shown in a visible Claude editor tab (the active tab of each editor
   * group). Tabs opened through this list are known; others are matched by title.
   */
  visibleSessions(lookup: (tabLabel: string) => string | undefined): string[];
}

function isClaudeTab(tab: vscode.Tab): boolean {
  return tab.input instanceof vscode.TabInputWebview && tab.input.viewType.includes("claudeVSCodePanel");
}

/**
 * Learns which Claude editor tab shows which session, for sessions opened
 * through this extension, so "on screen" can be told without guessing.
 */
export function registerTabSync(_context: vscode.ExtensionContext): TabSync {
  const tabToSession = new WeakMap<vscode.Tab, string>();

  return {
    visibleSessions(lookup) {
      const out: string[] = [];
      for (const group of vscode.window.tabGroups.all) {
        const tab = group.activeTab;
        if (!tab || !isClaudeTab(tab)) continue;
        const id = tabToSession.get(tab) ?? lookup(tab.label);
        if (id) out.push(id);
      }
      return out;
    },
    track(sessionId: string): void {
      const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
      if (tab && isClaudeTab(tab)) {
        tabToSession.set(tab, sessionId);
      }
    },
  };
}

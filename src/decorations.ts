import * as vscode from "vscode";
import type { SessionStores } from "./sessionStores";
import type { LiveStatus } from "./liveStatus";
import { isFaded } from "./fade";
import { groupColor } from "./display";

const SCHEME = "session-desk";

export function sessionUri(sessionId: string): vscode.Uri {
  return vscode.Uri.from({ scheme: SCHEME, path: `/session/${sessionId}` });
}
export function groupUri(name: string): vscode.Uri {
  return vscode.Uri.from({ scheme: SCHEME, path: `/group/${encodeURIComponent(name)}` });
}

export function closedSectionUri(name: string): vscode.Uri {
  return vscode.Uri.from({ scheme: SCHEME, path: `/closed/${encodeURIComponent(name)}` });
}

/** A collapsed group: a darker, colder grey than the sessions', so the two are not mistaken for each other. */
export const COLLAPSED_COLOR = "sessionDesk.collapsedGroup";

/**
 * Colors offered for groups. The first six are the theme's chart colors; the
 * rest are contributed in package.json (`contributes.colors`), so a theme can
 * still override them.
 */
export const GROUP_COLORS: { label: string; value: string }[] = [
  { label: "Red", value: "charts.red" },
  { label: "Orange", value: "charts.orange" },
  { label: "Yellow", value: "charts.yellow" },
  { label: "Green", value: "charts.green" },
  { label: "Blue", value: "charts.blue" },
  { label: "Purple", value: "charts.purple" },
  { label: "Pink", value: "sessionDesk.pink" },
  { label: "Magenta", value: "sessionDesk.magenta" },
  { label: "Teal", value: "sessionDesk.teal" },
  { label: "Cyan", value: "sessionDesk.cyan" },
  { label: "Lime", value: "sessionDesk.lime" },
  { label: "Gold", value: "sessionDesk.gold" },
  { label: "Brown", value: "sessionDesk.brown" },
  { label: "Indigo", value: "sessionDesk.indigo" },
  { label: "Crimson", value: "sessionDesk.crimson" },
  { label: "Coral", value: "sessionDesk.coral" },
  { label: "Peach", value: "sessionDesk.peach" },
  { label: "Sand", value: "sessionDesk.sand" },
  { label: "Olive", value: "sessionDesk.olive" },
  { label: "Mint", value: "sessionDesk.mint" },
  { label: "Emerald", value: "sessionDesk.emerald" },
  { label: "Sky", value: "sessionDesk.sky" },
  { label: "Cobalt", value: "sessionDesk.cobalt" },
  { label: "Lavender", value: "sessionDesk.lavender" },
  { label: "Violet", value: "sessionDesk.violet" },
  { label: "Plum", value: "sessionDesk.plum" },
  { label: "Slate", value: "sessionDesk.slate" },
  { label: "Gray", value: "sessionDesk.gray" },
];

/**
 * Tree items can't style their own label, so the label color and the unread
 * badge come from a decoration provider keyed by a private URI scheme.
 */
export class SessionDecorations implements vscode.FileDecorationProvider {
  private readonly _onDidChange = new vscode.EventEmitter<vscode.Uri[]>();
  readonly onDidChangeFileDecorations = this._onDidChange.event;
  /** What each URI VS Code asked about was last given, so a refresh only re-sends what changed. */
  private readonly given = new Map<string, { uri: vscode.Uri; key: string }>();

  constructor(
    private readonly stores: SessionStores,
    private readonly liveStatuses: () => Map<string, LiveStatus> | undefined = () => undefined,
    private readonly now: () => number = () => Date.now(),
    private readonly isCollapsed: (group: string) => boolean = () => false,
  ) {}

  /**
   * Tell VS Code about the decorations that changed. Firing "everything changed"
   * makes it drop every decoration and ask again, and the labels flash uncolored
   * in between; so only the URIs whose decoration is now different are sent.
   */
  refresh(): void {
    const changed: vscode.Uri[] = [];
    for (const [id, entry] of this.given) {
      const key = keyOf(this.compute(entry.uri));
      if (key !== entry.key) {
        this.given.set(id, { uri: entry.uri, key });
        changed.push(entry.uri);
      }
    }
    if (changed.length) this._onDidChange.fire(changed);
  }

  provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
    if (uri.scheme !== SCHEME) return undefined;
    const decoration = this.compute(uri);
    this.given.set(uri.toString(), { uri, key: keyOf(decoration) });
    return decoration;
  }

  private compute(uri: vscode.Uri): vscode.FileDecoration | undefined {
    const [, kind, rest] = uri.path.split("/");
    // Session names are only ever the default text color or grey: any other color
    // on a name means a group. A decoration's color also paints its badge.
    if (kind === "session" && this.stores.unread.has(rest)) {
      return new vscode.FileDecoration("●", "Unread reply");
    }
    if (kind === "session" && this.stores.inProgress.has(rest)) {
      // In progress: never faded, open or closed. The yellow is on the row's icon (treeProvider).
      return new vscode.FileDecoration("◆", "In progress");
    }
    if (kind === "session") {
      const minutes = vscode.workspace.getConfiguration("sessionDesk").get<number>("fadeIdleAfterMinutes", 10);
      if (isFaded(rest, this.liveStatuses(), false, this.now(), minutes * 60_000)) {
        return new vscode.FileDecoration(undefined, undefined, new vscode.ThemeColor("disabledForeground"));
      }
    }
    if (kind === "closed") {
      return new vscode.FileDecoration(undefined, undefined, new vscode.ThemeColor("disabledForeground"));
    }
    if (kind === "group") {
      const group = decodeURIComponent(rest);
      // A collapsed group is put aside: faded, whatever its color. The color is back when it is expanded.
      const color = this.isCollapsed(group) ? COLLAPSED_COLOR : groupColor(group, this.stores);
      if (color) return new vscode.FileDecoration(undefined, undefined, new vscode.ThemeColor(color));
    }
    return undefined;
  }
}

function keyOf(d: vscode.FileDecoration | undefined): string {
  return d ? `${d.badge ?? ""}|${d.color?.id ?? ""}` : "";
}

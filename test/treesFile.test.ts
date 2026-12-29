import { describe, it, expect } from "vitest";
import { findSession, parseTrees, sessionsOf, treeInDesk, treeMarks } from "../src/treesFile";

const A = "aaaaaaaa-1111-2222-3333-444444444444";
const B = "bbbbbbbb-1111-2222-3333-444444444444";
const C = "cccccccc-1111-2222-3333-444444444444";
const D = "dddddddd-1111-2222-3333-444444444444";
const open = (id: string) => `vscode://anthropic.claude-code/open?session=${id}`;

const FILE = `# Tree

## 🌳 [Site · launch](${open(A)}) · 27/12 · \`aaaaaaaa\`

### Back-end
- [x] Done
- [ ] Database: \`tables\`
  - 🌿 **[Offshoot 1](${open(B)})**: Database
    - Origin: "talk about **tables**…"
    - [ ] Rules
    - [x] Old
    - [ ] App
      - 🌿 **[Offshoot 1.1](vscode://anthropic.claude-code/open?prompt=%2Foffshoot%20continue%0Ahi)**: Android
        - Origin: other
- [ ] Restart the server

### Front-end
- [x] Colors
  - ✅ **Offshoot 2**: palette \`cccccccc\`
    - Conclusion: two are enough
- [ ] Fonts

## Notes
- [ ] not in a tree

## 🌳 Plain theme · 15/10 · \`dddddddd\`
- [ ] Only point
`;

describe("parseTrees", () => {
  const [site, plain, ...rest] = parseTrees(FILE);

  it("reads trunks, by link or by short id", () => {
    expect(rest).toEqual([]);
    expect(site).toMatchObject({ title: "Site · launch", date: "27/12", session: A, line: 2 });
    expect(plain).toMatchObject({ title: "Plain theme", date: "15/10", session: "dddddddd" });
    expect(plain.points.map((p) => p.text)).toEqual(["Only point"]);
  });

  it("lists the open points no offshoot is taking care of", () => {
    expect(site.points.map((p) => [p.text, p.heading])).toEqual([["Restart the server", "Back-end"], ["Fonts", "Front-end"]]);
  });

  it("nests offshoots under their trunk or offshoot, with where they came from", () => {
    expect(site.offshoots.map((o) => o.number)).toEqual(["1", "2"]);
    const [one, two] = site.offshoots;
    expect(one).toMatchObject({ title: "Database", session: B, closed: false, from: "Database: tables", origin: '"talk about tables…"' });
    expect(one.points.map((p) => p.text)).toEqual(["Rules"]);
    expect(one.offshoots[0]).toMatchObject({ number: "1.1", title: "Android", from: "App", session: undefined, prompt: "/offshoot continue\nhi" });
    expect(two).toMatchObject({ title: "palette", session: "cccccccc", closed: true, conclusion: "two are enough" });
  });

  it("survives CRLF, code blocks and broken links", () => {
    expect(parseTrees(FILE.replace(/\n/g, "\r\n"))).toEqual(parseTrees(FILE));
    expect(parseTrees("```\n## 🌳 No\n```")).toEqual([]);
    expect(parseTrees("## 🌳 T\n- [ ] p\n  - 🌿 **[Offshoot 1](x?prompt=%E0%A4)**: a")[0].offshoots[0].prompt).toBeUndefined();
    expect(parseTrees("")).toEqual([]);
  });
});

describe("trees and sessions", () => {
  const [site, plain] = parseTrees(FILE);

  it("finds a session by its whole or short id, never by a guess", () => {
    expect(findSession("cccccccc", [A, C])).toBe(C);
    expect(findSession(B, [A, C])).toBeUndefined();
    expect(findSession("cccccccc", [C, "cccccccc-9"])).toBeUndefined();
    expect(findSession("ccc", [C])).toBeUndefined();
  });

  it("marks each session of a tree", () => {
    expect(sessionsOf(site)).toEqual([A, B, "cccccccc"]);
    const marks = treeMarks([site, plain], [A, B, C, D]);
    expect([A, B, C, D].map((id) => marks.get(id)?.mark)).toEqual(["🌳", "🌿 1", "✅ 2", "🌳"]);
    expect(marks.get(B)?.note).toBe('Offshoot 1 of "Site · launch"');
  });

  it("shows a tree in the desks of its conversations, or everywhere when none has a group", () => {
    const inDesk = (group: Record<string, boolean>) => treeInDesk(site, [A, B, C], (id) => group[id]);
    expect(inDesk({ [A]: false, [B]: true })).toBe(true);
    expect(inDesk({ [A]: false })).toBe(false);
    expect(inDesk({})).toBe(true);
  });
});

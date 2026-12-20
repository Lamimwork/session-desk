import { describe, it, expect } from "vitest";
import { parseOutline, inlineHtml, isPast, outlineHtml } from "../src/tasksOutline";

const FILE = [
  "# Tasks",
  "",
  "> Intro that is not shown.",
  "",
  "## Hoje",
  "",
  "Up to 3 items.",
  "",
  "- [ ] **07/12 · Site · monthly review** *(me)*: late.",
  "- [ ] **25/12 · Site · not yet**",
  "",
  "## Waiting",
  "",
  "### Ana",
  "",
  "- [ ] **11/12 · Ana · Radar · story template** (asked) · `Radar/context.md`.",
  "",
  "### Others",
  "",
  "Nothing waiting.",
  "",
  "## By project",
  "",
  "### Redes Sociais",
  "",
  "- [ ] 🔴 **X · follow** the <weather> service",
  "  continued on the next line, see https://example.org/a.",
  "- [x] **done item**",
  "  - [ ] nested [link](https://github.com/x/y/pull/1)",
  "",
  "```",
  "- [ ] inside a code block",
  "```",
].join("\r\n");

const NOW = new Date(2026, 11, 19);

describe("parseOutline", () => {
  const root = parseOutline(FILE, "hoje", NOW);
  it("keeps the headings in file order and drops the empty ones", () => {
    expect(root.children.map((s) => s.id)).toEqual(["Hoje", "Waiting", "By project"]);
    expect(root.children[1].children.map((s) => s.id)).toEqual(["Waiting / Ana"]);
  });
  it("counts open items through the sub-sections, and the urgent ones", () => {
    expect(root.open).toBe(5);
    expect(root.children.map((s) => s.open)).toEqual([2, 1, 2]);
    expect(root.children[2].urgent).toBe(1);
  });
  it("skips done items and code blocks, keeps lines and nesting", () => {
    const items = root.children[2].children[0].items;
    expect(items.map((i) => [i.line, i.depth])).toEqual([[25, 0], [28, 1]]);
  });
  it("splits marker, lead and rest, and joins continuation lines", () => {
    const [first] = root.children[2].children[0].items;
    expect(first.marker).toBe("🔴");
    expect(first.lead).toBe("X · follow");
    expect(first.rest).toBe('the &lt;weather&gt; service continued on the next line, see <a data-href="https://example.org/a">https://example.org/a</a>.');
  });
  it("marks today's items whose date has passed", () => {
    expect(root.children[0].items.map((i) => i.overdue)).toEqual([true, false]);
    expect(root.children[1].children[0].items[0].overdue).toBe(false);
  });
});

describe("inlineHtml", () => {
  it("renders bold, italic, code, links and escapes the rest", () => {
    expect(inlineHtml("**a** *b* `c` [d](https://e.f) <g>")).toBe(
      '<strong>a</strong> <em>b</em> <code>c</code> <a data-href="https://e.f">d</a> &lt;g&gt;',
    );
  });
  it("marks code spans that look like paths", () => {
    expect(inlineHtml("`Cruz/Pasta/` `notes.md` `/desengasgo/`")).toBe(
      '<code class="path" data-path="Cruz/Pasta/">Cruz/Pasta/</code> <code class="path" data-path="notes.md">notes.md</code> <code class="path" data-path="/desengasgo/">/desengasgo/</code>',
    );
  });
});

describe("isPast", () => {
  it("compares day and month with today, last year when far ahead", () => {
    expect(isPast("18/12", NOW)).toBe(true);
    expect(isPast("19/12", NOW)).toBe(false);
    expect(isPast("02/01", NOW)).toBe(false);
    expect(isPast("not a date", NOW)).toBe(false);
    expect(isPast("30/11", new Date(2027, 0, 5))).toBe(true);
  });
});

describe("outlineHtml", () => {
  const root = parseOutline(FILE, "Hoje", NOW);
  it("folds the collapsed sections and shows counts", () => {
    const html = outlineHtml(root, new Set(["Waiting"]));
    expect(html).toContain('<section class="level-2 closed" data-id="Waiting">');
    expect(html).toContain('<span class="count"><span class="urgent">🔴1</span> 2</span>');
    expect(html).toContain('class="item overdue');
  });
  it("says so when nothing is open", () => {
    expect(outlineHtml(parseOutline("# T\n- [x] done"), new Set())).toContain("No open items.");
  });
});

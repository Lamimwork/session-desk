import { describe, it, expect } from "vitest";
import { parseTasks, tasksFor, knownTags, tasksSummary } from "../src/tasksFile";

const FILE = [
  "# Tasks",
  "",
  "## Hoje",
  "",
  "- [ ] **07/12 · Site · monthly review** *(me)*: late.",
  "",
  "## Waiting",
  "",
  "### Ana",
  "",
  "- [ ] **11/12 · Ana · Radar · story template** (asked on the 11th) · `Radar/context.md`.",
  "",
  "## By project",
  "",
  "### Redes Sociais",
  "",
  "- [ ] **X · follow the weather service**",
  "- [ ] **Export the numbers** for the diagnosis.",
  "- [x] **Redes Sociais · already done**",
  "  - [ ] **Site · send the proposal**",
  "",
  "### Petrópolis",
  "",
  "- [ ] 🔴 **Petrópolis · approve the art**",
  "* [ ] plain item without bold",
].join("\r\n");

describe("parseTasks", () => {
  const tasks = parseTasks(FILE, "hoje");
  it("keeps only open items, with their line", () => {
    expect(tasks.map((t) => t.line)).toEqual([4, 10, 16, 17, 19, 23, 24]);
  });
  it("splits the bold lead into tags and cleans the rest", () => {
    expect(tasks[1]).toMatchObject({
      lead: "11/12 · Ana · Radar · story template",
      tags: ["11/12", "Ana", "Radar", "story template"],
      rest: "(asked on the 11th) · Radar/context.md.",
      headings: ["Waiting", "Ana"],
      today: false,
    });
    expect(tasks[0].rest).toBe("(me): late.");
  });
  it("marks the items under the today heading, whatever its case", () => {
    expect(tasks.map((t) => t.today)).toEqual([true, false, false, false, false, false, false]);
  });
  it("drops a heading when one of the same or a higher level follows", () => {
    expect(tasks[5].headings).toEqual(["By project", "Petrópolis"]);
  });
  it("uses the whole text as the lead when nothing is bold", () => {
    expect(tasks[6]).toMatchObject({ lead: "plain item without bold", rest: "" });
  });
});

describe("tasksFor", () => {
  const tasks = parseTasks(FILE, "Hoje");
  it("matches a part of the lead or a heading above, ignoring case and accents", () => {
    expect(tasksFor(tasks, "radar").open.map((t) => t.line)).toEqual([10]);
    expect(tasksFor(tasks, "redes sociais").open.map((t) => t.line)).toEqual([16, 17, 19]);
    expect(tasksFor(tasks, "petropolis").open.map((t) => t.line)).toEqual([23, 24]);
  });
  it("leaves today's items out of the count and raises the flag instead", () => {
    expect(tasksFor(tasks, "Site")).toMatchObject({ today: true });
    expect(tasksFor(tasks, "Site").open.map((t) => t.line)).toEqual([19]);
    expect(tasksFor(tasks, "Radar").today).toBe(false);
  });
  it("finds nothing for an unknown or empty tag", () => {
    expect(tasksFor(tasks, "Nope")).toEqual({ open: [], today: false });
    expect(tasksFor(tasks, " ")).toEqual({ open: [], today: false });
  });
});

describe("knownTags", () => {
  it("lists areas and headings, without dates, actions or the today heading", () => {
    const tags = knownTags(parseTasks(FILE, "Hoje"), "Hoje").map((t) => t.tag);
    expect(tags).toEqual(expect.arrayContaining(["Site", "Ana", "Radar", "X", "Redes Sociais", "Petrópolis", "Waiting"]));
    expect(tags).not.toContain("Hoje");
    expect(tags).not.toContain("Tasks");
    expect(tags).not.toContain("11/12");
    expect(tags).not.toContain("story template");
  });
  it("puts the most used first", () => {
    expect(knownTags(parseTasks(FILE, "Hoje"), "Hoje")[0].count).toBe(5); // "By project" holds the most
  });
});

describe("tasksSummary", () => {
  const task = parseTasks("- [ ] **A · b**")[0];
  it("says how many are open and whether one is for today", () => {
    expect(tasksSummary({ open: [task, task], today: true })).toBe("2 tasks · today");
    expect(tasksSummary({ open: [task], today: false })).toBe("1 task");
    expect(tasksSummary({ open: [], today: true })).toBe("today");
    expect(tasksSummary({ open: [], today: false })).toBe("");
  });
});

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { titleOf, summarize, scanSessions, listSessions, TitleCache } from "../src/sessionScanner";

function userText(text: string): string {
  return JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text }] } });
}
function userImage(): string {
  return JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "image", source: { type: "base64", data: "AAA" } }] } });
}
function assistant(text: string): string {
  return JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } });
}

describe("titleOf", () => {
  it("returns the first human text prompt", () => {
    const jsonl = [userText("Add a pin feature"), assistant("Sure")].join("\n");
    expect(titleOf(jsonl)).toBe("Add a pin feature");
  });
  it("skips image-only and system-injected user messages", () => {
    const jsonl = [
      userImage(),
      userText("<ide_opened_file>some file</ide_opened_file>"),
      userText("<system-reminder>noise</system-reminder>"),
      userText("Real question here"),
    ].join("\n");
    expect(titleOf(jsonl)).toBe("Real question here");
  });
  it("collapses whitespace and truncates long titles", () => {
    expect(titleOf(userText("a\t\t  b\n c"))).toBe("a b c");
    const long = "word ".repeat(40).trim();
    expect(titleOf(userText(long)).length).toBeLessThanOrEqual(60);
  });
  it("tolerates malformed lines", () => {
    const jsonl = ["{not json", userText("After bad line")].join("\n");
    expect(titleOf(jsonl)).toBe("After bad line");
  });
  it("returns empty string when no human prompt exists", () => {
    expect(titleOf([userImage(), assistant("hi")].join("\n"))).toBe("");
  });
  it("handles string content (not array)", () => {
    const jsonl = JSON.stringify({ type: "user", message: { role: "user", content: "Plain string prompt" } });
    expect(titleOf(jsonl)).toBe("Plain string prompt");
  });
  it("skips context blocks the VS Code extension injects before the prompt", () => {
    const jsonl = [
      userText("<local-command-caveat>Caveat: the command below…</local-command-caveat>"),
      userText("<browser_instruction># Claude in Chrome…</browser_instruction>"),
      userText("Real question here"),
    ].join("\n");
    expect(titleOf(jsonl)).toBe("Real question here");
  });
  it("prefers the auto-generated title over the first prompt, using the latest one", () => {
    const jsonl = [
      userText("First prompt"),
      JSON.stringify({ type: "ai-title", aiTitle: "Old title" }),
      JSON.stringify({ type: "ai-title", aiTitle: "Newer title" }),
    ].join("\n");
    expect(titleOf(jsonl)).toBe("Newer title");
  });
  it("prefers the user-set title over the auto-generated one", () => {
    const jsonl = [
      JSON.stringify({ type: "custom-title", customTitle: "My name" }),
      userText("First prompt"),
      JSON.stringify({ type: "ai-title", aiTitle: "Auto title" }),
    ].join("\n");
    expect(titleOf(jsonl)).toBe("My name");
  });
});

describe("scanSessions", () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "csp-")); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it("returns [] for a missing directory", async () => {
    expect(await scanSessions(path.join(dir, "nope"))).toEqual([]);
  });

  it("reads sessions and sorts by mtime descending with fallback titles", async () => {
    const older = path.join(dir, "11111111-1111-1111-1111-111111111111.jsonl");
    const newer = path.join(dir, "22222222-2222-2222-2222-222222222222.jsonl");
    fs.writeFileSync(older, userText("Older session"));
    fs.writeFileSync(newer, userImage()); // no human text -> fallback title
    fs.utimesSync(older, new Date(1000), new Date(1000));
    fs.utimesSync(newer, new Date(2000), new Date(2000));

    const out = await scanSessions(dir);
    expect(out.map((s) => s.sessionId)).toEqual([
      "22222222-2222-2222-2222-222222222222",
      "11111111-1111-1111-1111-111111111111",
    ]);
    expect(out[1].title).toBe("Older session");
    expect(out[0].title).toContain("22222222"); // fallback includes short id
    expect(out[1].filePath).toBe(older);
    expect(out[0].filePath).toBe(newer);
  });

  it("lists without reading titles, and the cache re-reads only changed files", async () => {
    const file = path.join(dir, "33333333-3333-3333-3333-333333333333.jsonl");
    fs.writeFileSync(file, userText("First"));
    fs.utimesSync(file, new Date(1000), new Date(1000));
    const listed = await listSessions(dir);
    expect(listed[0].title).toBe("");

    const cache = new TitleCache();
    expect((await cache.fill(listed))[0].title).toBe("First");
    fs.writeFileSync(file, userText("Changed"));
    fs.utimesSync(file, new Date(1000), new Date(1000)); // same mtime: cached title kept
    expect((await cache.fill(await listSessions(dir)))[0].title).toBe("First");
    fs.utimesSync(file, new Date(2000), new Date(2000)); // newer mtime: re-read
    expect((await cache.fill(await listSessions(dir)))[0].title).toBe("Changed");
  });
});

describe("summarize", () => {
  const toolResult = JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", content: "42" }] } });
  it("gives the last typed request and the end of the last answer", () => {
    const jsonl = [userText("First ask"), assistant("First answer"), userText("Second ask"), toolResult, assistant("Working"), assistant("Done, see the PR")].join("\n");
    expect(summarize(jsonl)).toEqual({ title: "First ask", lastPrompt: "Second ask", lastReply: "Done, see the PR" });
  });
  it("keeps what the user typed when the message also carries injected blocks", () => {
    const mixed = JSON.stringify({ type: "user", message: { role: "user", content: [
      { type: "text", text: "<ide_opened_file>a.ts</ide_opened_file>" },
      { type: "text", text: "Fix the  bug\nplease" },
      { type: "text", text: "<system-reminder>noise</system-reminder>" },
    ] } });
    expect(summarize(mixed).lastPrompt).toBe("Fix the bug please");
  });
  it("ignores harness notes, compaction summaries, interruptions and side chains", () => {
    const line = (extra: object, text: string) => JSON.stringify({ type: "user", ...extra, message: { role: "user", content: text } });
    const jsonl = [
      userText("The real request"),
      line({ isMeta: true }, "meta note"),
      line({ isCompactSummary: true }, "This session is being continued"),
      line({ isSidechain: true }, "subagent prompt"),
      line({}, "[Request interrupted by user]"),
      line({}, "<task-notification>done</task-notification>"),
      JSON.stringify({ type: "assistant", isSidechain: true, message: { role: "assistant", content: [{ type: "text", text: "side" }] } }),
    ].join("\n");
    expect(summarize(jsonl)).toMatchObject({ lastPrompt: "The real request", lastReply: "" });
  });
  it("uses the last-prompt line Claude Code records", () => {
    const jsonl = [userText("Old"), JSON.stringify({ type: "last-prompt", lastPrompt: "Recorded  prompt" })].join("\n");
    expect(summarize(jsonl).lastPrompt).toBe("Recorded prompt");
  });
  it("takes an answer's last text block and cuts long texts", () => {
    const reply = JSON.stringify({ type: "assistant", message: { role: "assistant", content: [
      { type: "text", text: "Intro" }, { type: "tool_use", name: "x" }, { type: "text", text: "y".repeat(500) },
    ] } });
    const out = summarize([userText("z".repeat(500)), reply].join("\n"));
    expect(out.lastReply.length).toBe(300);
    expect(out.lastReply.endsWith("…")).toBe(true);
    expect(out.lastPrompt.length).toBe(300);
  });
  it("the cache carries the request and the answer along with the title", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sd-sum-"));
    try {
      fs.writeFileSync(path.join(dir, "44444444-4444-4444-4444-444444444444.jsonl"), [userText("Ask"), assistant("Answer")].join("\n"));
      const [s] = await new TitleCache().fill(await listSessions(dir));
      expect(s).toMatchObject({ title: "Ask", lastPrompt: "Ask", lastReply: "Answer" });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

import { describe, it, expect } from "vitest";
import { EMOJI_SECTIONS, emojisInUse } from "../src/emojiChoices";

describe("emoji choices", () => {
  it("offers each emoji once, with keywords", () => {
    const all = EMOJI_SECTIONS.flatMap((s) => s.items);
    expect(new Set(all.map((i) => i.emoji)).size).toBe(all.length);
    expect(all.every((i) => i.keywords.trim().length > 0)).toBe(true);
  });

  it("lists emojis in use, most used first, skipping empty values", () => {
    expect(emojisInUse(["🚀", "🔥", "", "🔥", "🚀", "🔥"])).toEqual(["🔥", "🚀"]);
    expect(emojisInUse([])).toEqual([]);
  });
});

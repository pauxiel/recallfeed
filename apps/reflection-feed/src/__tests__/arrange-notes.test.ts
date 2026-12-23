import { MarkdownConnector } from "@recallfeed/connectors";
import type { Source } from "@recallfeed/core";
import { describe, expect, it } from "vitest";
import { MAX_CARD_CHARS, arrangeNotes, markerTitle } from "../arrange-notes";

const SOURCE = {
  id: "00000000-0000-4000-8000-000000000000",
  name: "notes",
  type: "markdown",
  config: {},
  isActive: true,
  lastSyncedAt: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
} as unknown as Source;

/** What the real importer makes of the arranged text: one entry per card. */
async function cards(text: string): Promise<{ title: string | null; content: string }[]> {
  const notes = await new MarkdownConnector().import(SOURCE, { content: arrangeNotes(text) });
  return notes.map((note) => ({ title: note.title, content: note.content }));
}

/** A paragraph of about `chars` characters made of whole sentences. */
function prose(chars: number, word = "Grace"): string {
  const sentence = `${word} renews the mind every single morning without fail.`;
  return Array.from({ length: Math.ceil(chars / (sentence.length + 1)) }, () => sentence).join(" ");
}

describe("markerTitle", () => {
  it("reads chapter-style lines as headings", () => {
    expect(markerTitle("Chapter 5- Brainwashing:")).toBe("Chapter 5: Brainwashing");
    expect(markerTitle("Chapter 2:")).toBe("Chapter 2");
    expect(markerTitle("chapter 3 - Why is it so difficult to stop?:")).toBe("Chapter 3: Why is it so difficult to stop?");
    expect(markerTitle("Chapter 7- What am I giving up?")).toBe("Chapter 7: What am I giving up?");
    expect(markerTitle("Lesson 3 Faith")).toBe("Lesson 3: Faith");
    expect(markerTitle("DAY 12: Rest")).toBe("Day 12: Rest");
    expect(markerTitle("Part IV")).toBe("Part IV");
    expect(markerTitle("### Week 2 — Prayer")).toBe("Week 2: Prayer");
  });

  it("reads section words as headings", () => {
    expect(markerTitle("Preface:")).toBe("Preface");
    expect(markerTitle("  introduction  ")).toBe("Introduction");
    expect(markerTitle("CONCLUSION:")).toBe("Conclusion");
  });

  it("leaves ordinary sentences alone", () => {
    expect(markerTitle("Day 3 was hard.")).toBeNull();
    expect(markerTitle("Part 2 of the plan is simple")).toBeNull();
    expect(markerTitle("Chapter 4- This one is a sentence that ends.")).toBeNull();
    expect(markerTitle("Introduction to the book of Romans")).toBeNull();
    expect(markerTitle("Step civic duty")).toBeNull();
    expect(markerTitle("Step civic")).toBeNull();
    expect(markerTitle("Part iv")).toBeNull();
    expect(markerTitle("The chapter 5 summary")).toBeNull();
    expect(markerTitle(`Chapter 1: ${"word ".repeat(20)}`)).toBeNull();
    expect(markerTitle("")).toBeNull();
  });
});

describe("arrangeNotes", () => {
  it("turns chapter lines into cards, one per chapter", async () => {
    const result = await cards("Preface:\n\nWhy I wrote this.\n\nChapter 2- Habits:\n\n- one\n\nChapter 3:\nShort text.");
    expect(result).toEqual([
      { title: "Preface", content: "Why I wrote this." },
      { title: "Chapter 2: Habits", content: "• one" },
      { title: "Chapter 3", content: "Short text." },
    ]);
  });

  it("keeps existing headings and their text", async () => {
    const result = await cards("# Altars\n\nAn altar is a meeting place.\n\n## Healing\n\nGifts of healings.");
    expect(result.map((c) => c.title)).toEqual(["Altars", "Healing"]);
  });

  it("splits a long section into numbered parts at paragraph breaks", async () => {
    const one = prose(700, "Grace");
    const two = prose(700, "Mercy");
    const arranged = arrangeNotes(`## Healing\n\n${one}\n\n${two}`);
    expect(arranged).toBe(`## Healing (part 1 of 2)\n\n${one}\n\n## Healing (part 2 of 2)\n\n${two}\n`);
  });

  it("splits one very long paragraph at sentence ends, never mid-sentence", async () => {
    const paragraph = prose(3000);
    const result = await cards(`## Long\n\n${paragraph}`);
    expect(result.length).toBe(3);
    expect(result.map((c) => c.title)).toEqual(["Long (part 1 of 3)", "Long (part 2 of 3)", "Long (part 3 of 3)"]);
    for (const card of result) {
      expect(card.content.length).toBeLessThanOrEqual(MAX_CARD_CHARS);
      expect(card.content.endsWith("fail.")).toBe(true);
    }
    expect(result.map((c) => c.content).join(" ")).toBe(paragraph);
  });

  it("splits a huge run of text with no sentence ends at spaces", () => {
    const words = Array.from({ length: 600 }, (_, i) => `word${i}`).join(" ");
    const arranged = arrangeNotes(words);
    const bodies = arranged.split(/^## Part \d+ of \d+\n\n/m).filter(Boolean).map((b) => b.trim());
    expect(bodies.length).toBeGreaterThan(1);
    expect(bodies.every((b) => b.length <= MAX_CARD_CHARS)).toBe(true);
    expect(bodies.join(" ")).toBe(words);
  });

  it("keeps short notes with no headings as one untitled card", async () => {
    expect(await cards("Be still and know.")).toEqual([{ title: null, content: "Be still and know." }]);
  });

  it("titles long notes with no headings as parts", () => {
    const arranged = arrangeNotes(`${prose(700)}\n\n${prose(700)}`);
    expect(arranged.startsWith("## Part 1 of 2\n\n")).toBe(true);
    expect(arranged).toContain("\n## Part 2 of 2\n\n");
  });

  it("keeps numbered points numbered as written", async () => {
    const [card] = await cards("## Points\n\n3. Grieve not.\n\nSome text.\n\n4. Quench not.");
    expect(card?.content).toBe("(3) Grieve not.\n\nSome text.\n\n(4) Quench not.");
  });

  it("tidies bullets and removes italic marks but keeps bold", () => {
    expect(arrangeNotes("## A\n\n- one\n* two\n•three\nIt took *years* and _patience_ but **grace wins**."))
      .toBe("## A\n\n• one\n• two\n◦ three\nIt took years and patience but **grace wins**.\n");
  });

  it("keeps code blocks whole and untouched", () => {
    const code = "```js\n- not a bullet\n\n1. not a list\nlet x = a*b*c;\n```";
    expect(arrangeNotes(`## Snippet\n\n${code}`)).toBe(`## Snippet\n\n${code}\n`);
  });

  it("drops empty headings and wordless scraps before the first heading", () => {
    expect(arrangeNotes("2.\n\n## Empty\n\n## Full\n\nText here.")).toBe("## Full\n\nText here.\n");
  });

  it("handles Windows line endings and a byte-order mark", () => {
    expect(arrangeNotes("\uFEFFChapter 1:\r\nHello there.\r\n")).toBe("## Chapter 1\n\nHello there.\n");
  });

  it("handles old Mac line endings", () => {
    expect(arrangeNotes("Chapter 1:\rHello there.\r\rChapter 2:\rBye.")).toBe("## Chapter 1\n\nHello there.\n\n## Chapter 2\n\nBye.\n");
  });

  it("renumbers the parts when an arranged part grows too long", () => {
    const arranged = arrangeNotes(`## Long (part 1 of 2)\n\n${prose(3000)}`);
    expect(arranged.match(/^## .*$/gm)).toEqual(["## Long (part 1 of 3)", "## Long (part 2 of 3)", "## Long (part 3 of 3)"]);
  });

  it("gives the same result when run again, so re-uploads add no duplicates", () => {
    const samples = [
      "Preface:\n\nWhy.\n\nChapter 2- Habits:\n\n- one\n\n3. three",
      `## Long\n\n${prose(3000)}`,
      `${prose(800)}\n\n${prose(800)}`,
      "## A\n\n•x\n\n```\ncode\n```",
    ];
    for (const sample of samples) {
      const once = arrangeNotes(sample);
      expect(arrangeNotes(once)).toBe(once);
    }
  });
});

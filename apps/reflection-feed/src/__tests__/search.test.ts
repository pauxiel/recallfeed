import { describe, expect, it } from "vitest";
import { SEARCH_RESULT_LIMIT, cardName, searchCardsForPicture, searchOpenTab } from "../search";
import type { SearchableNote } from "../search";

const NOTES: SearchableNote[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    content: "faith in the morning",
    noteTitle: "Word for new season",
    category: "bible-study",
    categoryLabel: "Bible study",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    content: "a quiet verse",
    noteTitle: "Lamp to my feet",
    category: "bible-study",
    categoryLabel: "Bible study",
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    content: "faith in the budget",
    noteTitle: "The 7 baby steps",
    category: "Finance",
    categoryLabel: "Finance",
  },
  {
    id: "44444444-4444-4444-8444-444444444444",
    content: "unrelated",
    noteTitle: null,
    category: "growth",
    categoryLabel: "Growth",
  },
];

describe("searchOpenTab", () => {
  it("searches every note on All, and only the open tab otherwise", () => {
    expect(searchOpenTab(NOTES, null, "faith").map((note) => note.id)).toEqual([NOTES[0]?.id, NOTES[2]?.id]);
    expect(searchOpenTab(NOTES, "bible-study", "faith").map((note) => note.category)).toEqual(["bible-study"]);
    expect(searchOpenTab(NOTES, "Finance", "faith").map((note) => note.id)).toEqual([NOTES[2]?.id]);
    expect(searchOpenTab(NOTES, "growth", "faith")).toEqual([]);
  });

  it("matches the note text and the small heading, not the category name", () => {
    expect(searchOpenTab(NOTES, "bible-study", "lamp").map((note) => note.id)).toEqual([NOTES[1]?.id]);
    expect(NOTES[1]?.content.toLowerCase()).not.toContain("lamp");
    expect(searchOpenTab(NOTES, null, "Finance")).toEqual([]);
    expect(searchOpenTab(NOTES, "bible-study", "  FAITH  ").map((note) => note.id)).toEqual([NOTES[0]?.id]);
  });

  it("leaves the open tab unfiltered when there is no keyword", () => {
    expect(searchOpenTab(NOTES, "bible-study", "  ")).toHaveLength(2);
    expect(searchOpenTab(NOTES, null, "")).toHaveLength(NOTES.length);
  });
});

describe("searchCardsForPicture", () => {
  it("searches all notes and shows the category on each result", () => {
    const hits = searchCardsForPicture(NOTES, "faith");
    expect(hits.map((hit) => hit.category)).toEqual(["Bible study", "Finance"]);
    expect(hits.map((hit) => hit.name)).toEqual(["Word for new season", "The 7 baby steps"]);
    expect(hits.every((hit) => hit.category !== "")).toBe(true);
  });

  it("matches a heading that is not in the note text", () => {
    const hits = searchCardsForPicture(NOTES, "lamp to my feet");
    expect(hits).toEqual([
      expect.objectContaining({ id: NOTES[1]?.id, name: "Lamp to my feet", category: "Bible study" }),
    ]);
  });

  it("returns nothing for an empty keyword, and stops at the limit", () => {
    expect(searchCardsForPicture(NOTES, "   ")).toEqual([]);
    const many = Array.from({ length: SEARCH_RESULT_LIMIT + 5 }, (_, index) => ({
      id: `55555555-5555-4555-8555-${String(index).padStart(12, "0")}`,
      content: "shared word",
      noteTitle: null,
      category: index % 2 === 0 ? "bible-study" : "Finance",
      categoryLabel: index % 2 === 0 ? "Bible study" : "Finance",
    }));
    const hits = searchCardsForPicture(many, "shared");
    expect(hits).toHaveLength(SEARCH_RESULT_LIMIT);
    expect(new Set(hits.map((hit) => hit.category))).toEqual(new Set(["Bible study", "Finance"]));
  });
});

describe("cardName", () => {
  it("uses the heading, or a snippet, and can add the category", () => {
    expect(cardName({ noteTitle: "Budget", content: "long note" }, "Finance")).toBe("Budget (Finance)");
    expect(cardName({ noteTitle: null, content: "Save first, then spend." })).toBe("Save first, then spend.");
    expect(cardName({ noteTitle: "  ", content: "" })).toBe("Untitled card");
  });
});

import { describe, expect, it } from "vitest";
import { applyNoteChange } from "../feed-changes";
import type { CardView } from "../feed-mix";

function view(id: string, noteId: string, noteTitle: string | null = "Old"): CardView {
  return { id, noteId, cardType: "original", content: id, reviewCount: 0, sourceName: "Bible study", noteTitle, pictureUrl: null };
}

const ids = (cards: CardView[]): string[] => cards.map((card) => card.id);

describe("applyNoteChange", () => {
  const page = [view("a", "n1"), view("b", "n2"), view("c", "n3"), view("b2", "n2")];

  it("puts an edited note's new cards where its first old card was, and drops all its old cards", () => {
    const next = applyNoteChange(page, { noteId: "n2", removedCardIds: ["b", "b2"], newCards: [view("x", "n9"), view("y", "n9")], keptTitle: null });
    expect(ids(next)).toEqual(["a", "x", "y", "c"]);
  });

  it("removes a deleted note's cards and keeps the rest in order", () => {
    expect(ids(applyNoteChange(page, { noteId: "n2", removedCardIds: ["b", "b2"], newCards: [], keptTitle: null }))).toEqual(["a", "c"]);
  });

  it("renames every card of a kept note and adds a new part after its last card", () => {
    const next = applyNoteChange(page, { noteId: "n2", removedCardIds: [], newCards: [view("z", "n8")], keptTitle: "New" });
    expect(ids(next)).toEqual(["a", "b", "c", "b2", "z"]);
    expect(next.filter((card) => card.noteId === "n2").map((card) => card.noteTitle)).toEqual(["New", "New"]);
    expect(next.find((card) => card.id === "a")?.noteTitle).toBe("Old");
  });

  it("does not add a card twice and leaves the input alone", () => {
    const copy = [...page];
    const next = applyNoteChange(page, { noteId: "n1", removedCardIds: ["a"], newCards: [view("c", "n3")], keptTitle: null });
    expect(ids(next)).toEqual(["b", "c", "b2"]);
    expect(page).toEqual(copy);
  });
});

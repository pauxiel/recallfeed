import { ValidationError } from "@recallfeed/core";
import type { CardType, FeedItem, Note, Source } from "@recallfeed/core";
import { describe, expect, it } from "vitest";
import { MAX_EDIT_CHARS, deleteNoteForCard, editedMarkdown, noteForCard, replaceNote } from "../note-edits";
import type { NoteEditor } from "../note-edits";

const SOURCE: Source = {
  id: "s1",
  name: "bible-study",
  type: "markdown",
  config: {},
  isActive: true,
  lastSyncedAt: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

/**
 * An in-memory feed. Its import splits Markdown at `## ` headings and, like the real importer,
 * deduplicates notes by their text within the category: the same text keeps its note and only takes
 * the new heading.
 */
function fakeEditor(options: { failImport?: Error } = {}) {
  let next = 0;
  const id = (prefix: string): string => `${prefix}${++next}`;
  const notes = new Map<string, Note>();
  const cards = new Map<string, FeedItem>();
  const imports: string[] = [];
  const deletes: string[] = [];

  const addCard = (note: Note, cardType: CardType): FeedItem => {
    const card = {
      id: id("c"),
      noteId: note.id,
      sourceId: note.sourceId,
      cardType,
      content: cardType === "highlight" ? note.content.split(".")[0] ?? note.content : note.content,
      reviewCount: 3,
    } as FeedItem;
    cards.set(card.id, card);
    return card;
  };
  const addNote = (title: string | null, content: string, types: readonly CardType[] = ["original"]): { note: Note; cards: FeedItem[] } => {
    const note = { id: id("n"), sourceId: SOURCE.id, title, content, contentHash: content } as Note;
    notes.set(note.id, note);
    return { note, cards: types.map((type) => addCard(note, type)) };
  };

  const editor: NoteEditor = {
    getCard: async (cardId) => cards.get(cardId) ?? null,
    getNote: async (noteId) => notes.get(noteId) ?? null,
    getCardsOfNote: async (noteId) => [...cards.values()].filter((card) => card.noteId === noteId),
    getSource: async (sourceId) => (sourceId === SOURCE.id ? SOURCE : null),
    importMarkdown: async (markdown, metadata) => {
      imports.push(markdown);
      if (options.failImport) {
        throw options.failImport;
      }
      expect(metadata.name).toBe(SOURCE.name);
      const sections = markdown
        .split(/^## /m)
        .map((part) => part.trim())
        .filter((part) => part !== "")
        .map((part) => {
          const hasHeading = markdown.trimStart().startsWith("## ");
          const [first, ...rest] = part.split("\n");
          return hasHeading ? { title: first ?? "", content: rest.join("\n").trim() } : { title: null, content: part };
        });
      const noteIds: string[] = [];
      const feedItemIds: string[] = [];
      for (const section of sections) {
        const existing = [...notes.values()].find((note) => note.content === section.content);
        if (existing) {
          existing.title = section.title;
          noteIds.push(existing.id);
          continue;
        }
        const created = addNote(section.title, section.content, metadata.cardTypes);
        noteIds.push(created.note.id);
        feedItemIds.push(...created.cards.map((card) => card.id));
      }
      return { noteIds, feedItemIds };
    },
    deleteNote: async (noteId) => {
      deletes.push(noteId);
      if (!notes.delete(noteId)) {
        return { deleted: false, feedItemIds: [] };
      }
      const gone = [...cards.values()].filter((card) => card.noteId === noteId).map((card) => card.id);
      for (const cardId of gone) {
        cards.delete(cardId);
      }
      return { deleted: true, feedItemIds: gone };
    },
  };
  return { editor, notes, cards, imports, deletes, addNote };
}

describe("editedMarkdown", () => {
  it("puts the heading on a ## line and arranges the text like an upload", () => {
    expect(editedMarkdown("  Faith   and works ", "Some text.")).toBe("## Faith and works\n\nSome text.\n");
    expect(editedMarkdown("", "Just text.")).toBe("Just text.\n");
    const long = Array.from({ length: 6 }, (_, i) => `Paragraph ${i} ${"word ".repeat(60)}`).join("\n\n");
    expect(editedMarkdown("Long", long)).toContain("## Long (part 1 of");
  });
});

describe("noteForCard", () => {
  it("returns the whole note behind a highlight card, and null for a gone card", async () => {
    const fake = fakeEditor();
    const { cards } = fake.addNote("Grace", "Grace is enough. It always was.", ["original", "highlight"]);
    expect(await noteForCard(fake.editor, cards[1]!.id)).toEqual({
      title: "Grace",
      content: "Grace is enough. It always was.",
      isHighlight: true,
    });
    expect(await noteForCard(fake.editor, "missing")).toBeNull();
  });
});

describe("replaceNote", () => {
  it("imports the edited text first, then deletes the old note and moves each card's picture to the new card of its type", async () => {
    const fake = fakeEditor();
    const { note, cards: old } = fake.addNote("Grace", "Old text. More.", ["original", "highlight"]);

    const result = await replaceNote(fake.editor, old[0]!.id, { title: "Grace", content: "New text. More." }, ["original", "highlight"]);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(fake.imports).toEqual(["## Grace\n\nNew text. More.\n"]);
    expect(fake.deletes).toEqual([note.id]);
    expect(fake.notes.has(note.id)).toBe(false);
    expect(result.kept).toBe(false);
    expect(result.removedCardIds.sort()).toEqual(old.map((card) => card.id).sort());
    expect(result.newCards.map((card) => card.cardType)).toEqual(["original", "highlight"]);
    expect(result.newCards.every((card) => card.content.startsWith("New text"))).toBe(true);
    expect(result.moves.get(old[0]!.id)).toBe(result.newCards[0]!.id);
    expect(result.moves.get(old[1]!.id)).toBe(result.newCards[1]!.id);
    expect(result.message).toMatch(/review count again/);
  });

  it("keeps the note when only the heading changed, and deletes nothing", async () => {
    const fake = fakeEditor();
    const { note, cards } = fake.addNote("Old heading", "Same text.");

    const result = await replaceNote(fake.editor, cards[0]!.id, { title: "New heading", content: "Same text." }, ["original"]);

    expect(result).toMatchObject({ ok: true, kept: true, keptTitle: "New heading", removedCardIds: [], newCards: [] });
    expect(fake.deletes).toEqual([]);
    expect(fake.notes.get(note.id)?.title).toBe("New heading");
  });

  it("writes nothing when nothing changed", async () => {
    const fake = fakeEditor();
    const { cards } = fake.addNote("Grace", "Same text.");
    const result = await replaceNote(fake.editor, cards[0]!.id, { title: " Grace ", content: "Same text.\n" }, ["original"]);
    expect(result).toMatchObject({ ok: true, message: "No changes to save." });
    expect(fake.imports).toEqual([]);
    expect(fake.deletes).toEqual([]);
  });

  it("keeps the old note when the import fails", async () => {
    const fake = fakeEditor({ failImport: new ValidationError("content is too large", "VALIDATION_CONTENT") });
    const { note, cards } = fake.addNote("Grace", "Old text.");
    const result = await replaceNote(fake.editor, cards[0]!.id, { title: "Grace", content: "New text." }, ["original"]);
    expect(result).toEqual({ ok: false, message: "Not saved: content is too large." });
    expect(fake.deletes).toEqual([]);
    expect(fake.notes.has(note.id)).toBe(true);
  });

  it("does not show an unexpected error's details", async () => {
    const fake = fakeEditor({ failImport: new Error("connection string postgres://secret") });
    const { cards } = fake.addNote("Grace", "Old text.");
    const result = await replaceNote(fake.editor, cards[0]!.id, { title: "Grace", content: "New text." }, ["original"]);
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain("secret");
  });

  it("refuses empty, too long, or gone notes without writing", async () => {
    const fake = fakeEditor();
    const { cards } = fake.addNote("Grace", "Old text.");
    expect(await replaceNote(fake.editor, cards[0]!.id, { title: "Grace", content: "   " }, ["original"])).toMatchObject({ ok: false });
    expect(await replaceNote(fake.editor, cards[0]!.id, { title: "Grace", content: "x".repeat(MAX_EDIT_CHARS + 1) }, ["original"])).toMatchObject({ ok: false });
    expect(await replaceNote(fake.editor, cards[0]!.id, { title: "x".repeat(201), content: "New." }, ["original"])).toMatchObject({ ok: false });
    expect(await replaceNote(fake.editor, "missing", { title: "", content: "New." }, ["original"])).toMatchObject({ ok: false });
    expect(fake.imports).toEqual([]);
    expect(fake.deletes).toEqual([]);
  });

  it("merges into an existing note with the same text: the old one goes, and its picture has nowhere to move", async () => {
    const fake = fakeEditor();
    fake.addNote("Other", "Shared text.");
    const { note, cards } = fake.addNote("Grace", "Old text.");
    const result = await replaceNote(fake.editor, cards[0]!.id, { title: "Grace", content: "Shared text." }, ["original"]);
    expect(result).toMatchObject({ ok: true, kept: false, newCards: [] });
    if (!result.ok) return;
    expect(fake.notes.has(note.id)).toBe(false);
    expect(result.moves.get(cards[0]!.id)).toBeNull();
    expect(result.message).toMatch(/already another note/);
  });

  it("a long edit becomes several cards, and the picture goes to the first", async () => {
    const fake = fakeEditor();
    const { cards } = fake.addNote("Long", "Short.");
    const long = Array.from({ length: 6 }, (_, i) => `Paragraph ${i} ${"word ".repeat(60)}`).join("\n\n");
    const result = await replaceNote(fake.editor, cards[0]!.id, { title: "Long", content: long }, ["original"]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.newCards.length).toBeGreaterThan(1);
    expect(result.moves.get(cards[0]!.id)).toBe(result.newCards[0]!.id);
    expect(result.message).toMatch(new RegExp(`now ${result.newCards.length} cards`));
  });
});

describe("deleteNoteForCard", () => {
  it("deletes the whole note behind a card and reports every card it removed", async () => {
    const fake = fakeEditor();
    const { note, cards } = fake.addNote("Grace", "Some text. More.", ["original", "highlight"]);
    const other = fake.addNote("Other", "Other text.");

    const result = await deleteNoteForCard(fake.editor, cards[1]!.id);

    expect(result).toMatchObject({ ok: true, noteId: note.id, message: "Deleted the note and its 2 cards." });
    if (!result.ok) return;
    expect(result.removedCardIds.sort()).toEqual(cards.map((card) => card.id).sort());
    expect(fake.notes.has(other.note.id)).toBe(true);
  });

  it("says so when the card or note is already gone", async () => {
    const fake = fakeEditor();
    expect(await deleteNoteForCard(fake.editor, "missing")).toMatchObject({ ok: false });
    const { note, cards } = fake.addNote("Grace", "Text.");
    fake.notes.delete(note.id);
    expect(await deleteNoteForCard(fake.editor, cards[0]!.id)).toMatchObject({ ok: false });
  });
});

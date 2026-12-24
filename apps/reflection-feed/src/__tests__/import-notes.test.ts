import { RecallFeedError, ValidationError } from "@recallfeed/core";
import type { CardType } from "@recallfeed/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CATEGORY_FROM_FILE,
  CATEGORY_NEW,
  MAX_UPLOAD_FILES,
  importNoteFiles,
  importPastedNotes,
  resolveCategory,
  sourceNameFromFile,
} from "../import-notes";
import type { NoteImporter } from "../import-notes";

type Call = { content: string; name?: string; cardTypes?: readonly CardType[] };

/** A stand-in importer that records calls and returns, or throws, what each file's source name asks for. */
function fakeImporter(outcomes: Record<string, number | Error> = {}): NoteImporter & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    async importMarkdown(content, metadata) {
      calls.push({ content, name: metadata.name, cardTypes: metadata.cardTypes });
      const outcome = outcomes[metadata.name ?? ""] ?? 1;
      if (outcome instanceof Error) {
        throw outcome;
      }
      return { notesImported: 1, feedItemsCreated: outcome };
    },
  };
}

const CARD_TYPES: readonly CardType[] = ["original", "highlight"];

function md(name: string, content: string): File {
  return new File([content], name, { type: "text/markdown" });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("sourceNameFromFile", () => {
  it("drops a Markdown or text extension, in any case", () => {
    expect(sourceNameFromFile("sermon-notes.md")).toBe("sermon-notes");
    expect(sourceNameFromFile("Book Highlights.MARKDOWN")).toBe("Book Highlights");
    expect(sourceNameFromFile("journal.txt")).toBe("journal");
  });

  it("keeps other names, and a name that is only an extension", () => {
    expect(sourceNameFromFile("notes")).toBe("notes");
    expect(sourceNameFromFile("notes.pdf")).toBe("notes.pdf");
    expect(sourceNameFromFile(".md")).toBe(".md");
  });
});

describe("importNoteFiles", () => {
  it("asks for a file when none was chosen, without importing", async () => {
    const importer = fakeImporter();
    const empty = new File([], "", { type: "application/octet-stream" });
    const result = await importNoteFiles(importer, [empty, "not a file"], CARD_TYPES);

    expect(result).toEqual({ ok: false, message: "Choose at least one .md file to upload.", feedItemsCreated: 0, imported: [] });
    expect(importer.calls).toHaveLength(0);
  });

  it("refuses more than the file limit, without importing any", async () => {
    const importer = fakeImporter();
    const files = Array.from({ length: MAX_UPLOAD_FILES + 1 }, (_, i) => md(`n${i}.md`, `## Note ${i}\nText`));
    const result = await importNoteFiles(importer, files, CARD_TYPES);

    expect(result.ok).toBe(false);
    expect(result.message).toBe(`Choose at most ${MAX_UPLOAD_FILES} files at a time.`);
    expect(importer.calls).toHaveLength(0);
  });

  it("accepts exactly the file limit", async () => {
    const importer = fakeImporter();
    const files = Array.from({ length: MAX_UPLOAD_FILES }, (_, i) => md(`n${i}.md`, `## Note ${i}\nText`));
    const result = await importNoteFiles(importer, files, CARD_TYPES);

    expect(importer.calls).toHaveLength(MAX_UPLOAD_FILES);
    expect(result.ok).toBe(true);
  });

  it("imports each file as its own source with the configured card types", async () => {
    const importer = fakeImporter({ first: 2, second: 1 });
    const result = await importNoteFiles(importer, [md("first.md", "## A\nOne"), md("second.txt", "## B\nTwo")], CARD_TYPES);

    expect(importer.calls).toEqual([
      { content: "## A\n\nOne\n", name: "first", cardTypes: CARD_TYPES },
      { content: "## B\n\nTwo\n", name: "second", cardTypes: CARD_TYPES },
    ]);
    expect(result).toEqual({
      ok: true,
      message: "Added 3 new cards from 2 files.",
      feedItemsCreated: 3,
      imported: [
        { file: "first.md", category: "first", cards: 2 },
        { file: "second.txt", category: "second", cards: 1 },
      ],
    });
  });

  it("arranges rough notes into card-sized sections before importing", async () => {
    const importer = fakeImporter();
    await importNoteFiles(importer, [md("rough.txt", "Chapter 2- Habits:\n- one\n- two")], CARD_TYPES);
    expect(importer.calls[0]?.content).toBe("## Chapter 2: Habits\n\n• one\n• two\n");
  });

  it("uses the singular for one card from one file", async () => {
    const result = await importNoteFiles(fakeImporter(), [md("one.md", "## One\nText")], CARD_TYPES);
    expect(result.message).toBe("Added 1 new card from 1 file.");
  });

  it("says so when the notes were already in the feed", async () => {
    const importer = fakeImporter({ again: 0 });
    const result = await importNoteFiles(importer, [md("again.md", "## Again\nSame")], CARD_TYPES);

    expect(result).toEqual({
      ok: true,
      message: "No new cards: these notes are already in your feed.",
      feedItemsCreated: 0,
      imported: [{ file: "again.md", category: "again", cards: 0 }],
    });
  });

  it("keeps importing after a file fails validation, and names that file", async () => {
    const tooBig = new ValidationError("Content is too large: 200000 bytes (maximum 102400)", "VALIDATION_SIZE");
    const importer = fakeImporter({ big: tooBig, fine: 1 });
    const result = await importNoteFiles(importer, [md("big.md", "big"), md("fine.md", "## Fine\nOk")], CARD_TYPES);

    expect(importer.calls).toHaveLength(2);
    expect(result.ok).toBe(false);
    expect(result.feedItemsCreated).toBe(1);
    // Only the file that was imported is recorded for the history.
    expect(result.imported).toEqual([{ file: "fine.md", category: "fine", cards: 1 }]);
    expect(result.message).toBe(
      "Added 1 new card from 1 file. Not imported: big.md (Content is too large: 200000 bytes (maximum 102400)).",
    );
  });

  it("reports an unexpected error generically and logs it without the notes", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const importer = fakeImporter({ secret: new Error("connection to db.example failed") });
    const result = await importNoteFiles(importer, [md("secret.md", "private words")], CARD_TYPES);

    expect(result).toEqual({ ok: false, message: "Not imported: secret.md (it could not be imported).", feedItemsCreated: 0, imported: [] });
    expect(log).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(log.mock.calls[0]);
    expect(logged).not.toContain("private words");
    expect(logged).not.toContain("db.example");
    expect(logged).toContain("uploadNotes");
  });

  it("treats a subclass of RecallFeedError as a file problem", async () => {
    const importer = fakeImporter({ x: new RecallFeedError("Content is not valid Unicode text", "VALIDATION_CONTENT") });
    const result = await importNoteFiles(importer, [md("x.md", "x")], CARD_TYPES);
    expect(result.message).toBe("Not imported: x.md (Content is not valid Unicode text).");
  });
});

describe("importNoteFiles with a category", () => {
  it("puts every file in the chosen category instead of its own name", async () => {
    const importer = fakeImporter();
    await importNoteFiles(importer, [md("a.md", "## A\nOne"), md("b.md", "## B\nTwo")], CARD_TYPES, "Finance");
    expect(importer.calls.map((c) => c.name)).toEqual(["Finance", "Finance"]);
  });
});

describe("resolveCategory", () => {
  it("uses each file's name only when that makes sense", () => {
    expect(resolveCategory(CATEGORY_FROM_FILE, null, true)).toEqual({ ok: true, category: null });
    expect(resolveCategory(null, null, true)).toEqual({ ok: true, category: null });
    expect(resolveCategory(CATEGORY_FROM_FILE, null, false)).toEqual({ ok: false, message: "Choose a category for these notes." });
    expect(resolveCategory("", null, false)).toEqual({ ok: false, message: "Choose a category for these notes." });
  });

  it("uses an existing category as chosen", () => {
    expect(resolveCategory("bible-study", null, false)).toEqual({ ok: true, category: "bible-study" });
  });

  it("uses the typed name for a new category, trimmed", () => {
    expect(resolveCategory(CATEGORY_NEW, "  Finance ", false)).toEqual({ ok: true, category: "Finance" });
    expect(resolveCategory(CATEGORY_NEW, "   ", true)).toEqual({ ok: false, message: "Type a name for the new category." });
    expect(resolveCategory(CATEGORY_NEW, null, true)).toEqual({ ok: false, message: "Type a name for the new category." });
  });
});

describe("importPastedNotes", () => {
  it("arranges pasted notes and imports them into the category", async () => {
    const importer = fakeImporter({ Finance: 2 });
    const result = await importPastedNotes(importer, "Chapter 1- Budget:\n- save first", "Finance", CARD_TYPES);
    expect(importer.calls).toEqual([{ content: "## Chapter 1: Budget\n\n• save first\n", name: "Finance", cardTypes: CARD_TYPES }]);
    expect(result).toEqual({
      ok: true,
      message: "Added 2 new cards to Finance.",
      feedItemsCreated: 2,
      imported: [{ file: null, category: "Finance", cards: 2 }],
    });
  });

  it("asks for text when the box is empty, without importing", async () => {
    const importer = fakeImporter();
    expect(await importPastedNotes(importer, "  \n ", "Finance", CARD_TYPES)).toEqual({
      ok: false,
      message: "Paste or type some notes first.",
      feedItemsCreated: 0,
      imported: [],
    });
    expect(await importPastedNotes(importer, null, "Finance", CARD_TYPES)).toMatchObject({ ok: false });
    expect(importer.calls).toHaveLength(0);
  });

  it("says so when the notes are already there", async () => {
    const result = await importPastedNotes(fakeImporter({ Finance: 0 }), "Some text here.", "Finance", CARD_TYPES);
    expect(result.message).toBe("No new cards: these notes are already in your feed.");
  });

  it("shows a validation problem, and hides anything else", async () => {
    const tooBig = new ValidationError("Content is too large: 200000 bytes (maximum 102400)", "VALIDATION_SIZE");
    expect((await importPastedNotes(fakeImporter({ Finance: tooBig }), "text", "Finance", CARD_TYPES)).message).toBe(
      "Not imported: Content is too large: 200000 bytes (maximum 102400).",
    );
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const result = await importPastedNotes(fakeImporter({ Finance: new Error("db.example down") }), "private words", "Finance", CARD_TYPES);
    expect(result).toEqual({ ok: false, message: "Not imported: the notes could not be saved.", feedItemsCreated: 0, imported: [] });
    expect(JSON.stringify(log.mock.calls)).not.toContain("private words");
    expect(JSON.stringify(log.mock.calls)).not.toContain("db.example");
  });
});

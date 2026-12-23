import { RecallFeedError, ValidationError } from "@recallfeed/core";
import type { CardType } from "@recallfeed/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_UPLOAD_FILES, importNoteFiles, sourceNameFromFile } from "../import-notes";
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

    expect(result).toEqual({ ok: false, message: "Choose at least one .md file to upload.", feedItemsCreated: 0 });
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
    expect(result).toEqual({ ok: true, message: "Added 3 new cards from 2 files.", feedItemsCreated: 3 });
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

    expect(result).toEqual({ ok: true, message: "No new cards: these notes are already in your feed.", feedItemsCreated: 0 });
  });

  it("keeps importing after a file fails validation, and names that file", async () => {
    const tooBig = new ValidationError("Content is too large: 200000 bytes (maximum 102400)", "VALIDATION_SIZE");
    const importer = fakeImporter({ big: tooBig, fine: 1 });
    const result = await importNoteFiles(importer, [md("big.md", "big"), md("fine.md", "## Fine\nOk")], CARD_TYPES);

    expect(importer.calls).toHaveLength(2);
    expect(result.ok).toBe(false);
    expect(result.feedItemsCreated).toBe(1);
    expect(result.message).toBe(
      "Added 1 new card from 1 file. Not imported: big.md (Content is too large: 200000 bytes (maximum 102400)).",
    );
  });

  it("reports an unexpected error generically and logs it without the notes", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const importer = fakeImporter({ secret: new Error("connection to db.example failed") });
    const result = await importNoteFiles(importer, [md("secret.md", "private words")], CARD_TYPES);

    expect(result).toEqual({ ok: false, message: "Not imported: secret.md (it could not be imported).", feedItemsCreated: 0 });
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

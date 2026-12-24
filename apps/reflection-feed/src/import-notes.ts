import { RecallFeedError } from "@recallfeed/core";
import type { CardType } from "@recallfeed/core";
import { arrangeNotes } from "./arrange-notes";

/**
 * The most files one upload accepts. Each file may be up to 100 KB, and Next.js refuses a Server Action
 * body over 1 MB, so five files always fit.
 */
export const MAX_UPLOAD_FILES = 5;

/** One file or paste that was imported, for the notes history. Only names and counts, never the text. */
export type ImportRecord = {
  /** The uploaded file's name, or null for pasted notes. */
  file: string | null;
  /** The stored category name the notes went into. */
  category: string;
  /** How many new cards it added. */
  cards: number;
};

/** What the upload form shows after a submission. `null` before the first one. */
export type UploadNotesState = { ok: boolean; message: string } | null;

/** The part of the feed engine an upload needs. `FeedEngine` satisfies it. */
export type NoteImporter = {
  importMarkdown(
    content: string,
    metadata: { name?: string; cardTypes?: readonly CardType[] },
  ): Promise<{ notesImported: number; feedItemsCreated: number }>;
};

/**
 * The source name for an uploaded file: its name without a `.md`, `.markdown` or `.txt` extension.
 * Uploading a file with the same name again reuses that source, so unchanged notes add no cards.
 *
 * @param fileName - The uploaded file's name.
 * @returns The source name.
 */
export function sourceNameFromFile(fileName: string): string {
  const base = fileName.replace(/\.(md|markdown|txt)$/i, "").trim();
  return base === "" ? fileName.trim() : base;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/**
 * Imports uploaded Markdown files into the feed, one source per file. Each file is first arranged
 * into card-sized sections by {@link arrangeNotes}, so rough notes work too.
 *
 * Files are imported one at a time, so a file that fails (too large, empty, not valid text) does not
 * stop the others. A RecallFeed error's message is shown, because it describes the file. Any other
 * error is logged without the file's content and reported generically.
 *
 * @param importer - The feed engine, or a stand-in.
 * @param entries - The form's `files` entries. Text entries and empty file inputs are ignored.
 * @param cardTypes - The card types to create, from `DEFAULT_CARD_TYPES`.
 * @param category - The category to put every file in, or null to use each file's name.
 * @returns The message for the form, and a record of each file that was imported.
 */
export async function importNoteFiles(
  importer: NoteImporter,
  entries: readonly FormDataEntryValue[],
  cardTypes: readonly CardType[],
  category: string | null = null,
): Promise<{ ok: boolean; message: string; feedItemsCreated: number; imported: ImportRecord[] }> {
  const files = entries.filter((entry): entry is File => typeof entry !== "string" && entry.size > 0);
  if (files.length === 0) {
    return { ok: false, message: "Choose at least one .md file to upload.", feedItemsCreated: 0, imported: [] };
  }
  if (files.length > MAX_UPLOAD_FILES) {
    return {
      ok: false,
      message: `Choose at most ${MAX_UPLOAD_FILES} files at a time.`,
      feedItemsCreated: 0,
      imported: [],
    };
  }

  let created = 0;
  let imported = 0;
  const records: ImportRecord[] = [];
  const failures: string[] = [];
  for (const file of files) {
    try {
      const name = category ?? sourceNameFromFile(file.name);
      const result = await importer.importMarkdown(arrangeNotes(await file.text()), { name, cardTypes });
      created += result.feedItemsCreated;
      imported += 1;
      records.push({ file: file.name, category: name, cards: result.feedItemsCreated });
    } catch (error) {
      if (error instanceof RecallFeedError) {
        failures.push(`${file.name} (${error.message})`);
      } else {
        console.error({
          error: error instanceof Error ? error.name : "unknown",
          source: "reflection-feed",
          operation: "uploadNotes",
        });
        failures.push(`${file.name} (it could not be imported)`);
      }
    }
  }

  const parts: string[] = [];
  if (imported > 0) {
    parts.push(
      created > 0
        ? `Added ${plural(created, "new card")} from ${plural(imported, "file")}.`
        : "No new cards: these notes are already in your feed.",
    );
  }
  if (failures.length > 0) {
    parts.push(`Not imported: ${failures.join(", ")}.`);
  }
  return { ok: failures.length === 0, message: parts.join(" "), feedItemsCreated: created, imported: records };
}

/** The upload form's category choice for files: each file's own name. */
export const CATEGORY_FROM_FILE = "__file";

/** The upload form's category choice for a new category, typed in the box beside it. */
export const CATEGORY_NEW = "__new";

/**
 * Works out the category the upload form asked for.
 *
 * @param choice - The dropdown value: {@link CATEGORY_FROM_FILE}, {@link CATEGORY_NEW} or an existing
 * category's stored name.
 * @param newName - What was typed for a new category.
 * @param allowFromFile - Whether "use each file's name" makes sense (files yes, pasted text no).
 * @returns The category to use (null means each file's own name), or the message to show instead.
 */
export function resolveCategory(
  choice: FormDataEntryValue | null,
  newName: FormDataEntryValue | null,
  allowFromFile: boolean,
): { ok: true; category: string | null } | { ok: false; message: string } {
  const value = typeof choice === "string" ? choice.trim() : "";
  if (value === "" || value === CATEGORY_FROM_FILE) {
    return allowFromFile
      ? { ok: true, category: null }
      : { ok: false, message: "Choose a category for these notes." };
  }
  if (value === CATEGORY_NEW) {
    const typed = typeof newName === "string" ? newName.trim() : "";
    return typed === ""
      ? { ok: false, message: "Type a name for the new category." }
      : { ok: true, category: typed };
  }
  return { ok: true, category: value };
}

/**
 * Imports notes pasted into the upload box, arranged into card-sized sections like a file.
 *
 * @param importer - The feed engine, or a stand-in.
 * @param text - The pasted notes.
 * @param category - The category to put them in.
 * @param cardTypes - The card types to create, from `DEFAULT_CARD_TYPES`.
 * @returns The message for the form, and a record of the paste when it was imported.
 */
export async function importPastedNotes(
  importer: NoteImporter,
  text: FormDataEntryValue | null,
  category: string,
  cardTypes: readonly CardType[],
): Promise<{ ok: boolean; message: string; feedItemsCreated: number; imported: ImportRecord[] }> {
  const notes = typeof text === "string" ? text : "";
  if (notes.trim() === "") {
    return { ok: false, message: "Paste or type some notes first.", feedItemsCreated: 0, imported: [] };
  }
  try {
    const result = await importer.importMarkdown(arrangeNotes(notes), { name: category, cardTypes });
    return {
      ok: true,
      message:
        result.feedItemsCreated > 0
          ? `Added ${plural(result.feedItemsCreated, "new card")} to ${category}.`
          : "No new cards: these notes are already in your feed.",
      feedItemsCreated: result.feedItemsCreated,
      imported: [{ file: null, category, cards: result.feedItemsCreated }],
    };
  } catch (error) {
    if (error instanceof RecallFeedError) {
      return { ok: false, message: `Not imported: ${error.message}.`, feedItemsCreated: 0, imported: [] };
    }
    console.error({
      error: error instanceof Error ? error.name : "unknown",
      source: "reflection-feed",
      operation: "pasteNotes",
    });
    return { ok: false, message: "Not imported: the notes could not be saved.", feedItemsCreated: 0, imported: [] };
  }
}

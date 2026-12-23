import { RecallFeedError } from "@recallfeed/core";
import type { CardType } from "@recallfeed/core";
import { arrangeNotes } from "./arrange-notes";

/**
 * The most files one upload accepts. Each file may be up to 100 KB, and Next.js refuses a Server Action
 * body over 1 MB, so five files always fit.
 */
export const MAX_UPLOAD_FILES = 5;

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
 * @returns The message for the form.
 */
export async function importNoteFiles(
  importer: NoteImporter,
  entries: readonly FormDataEntryValue[],
  cardTypes: readonly CardType[],
): Promise<{ ok: boolean; message: string; feedItemsCreated: number }> {
  const files = entries.filter((entry): entry is File => typeof entry !== "string" && entry.size > 0);
  if (files.length === 0) {
    return { ok: false, message: "Choose at least one .md file to upload.", feedItemsCreated: 0 };
  }
  if (files.length > MAX_UPLOAD_FILES) {
    return {
      ok: false,
      message: `Choose at most ${MAX_UPLOAD_FILES} files at a time.`,
      feedItemsCreated: 0,
    };
  }

  let created = 0;
  let imported = 0;
  const failures: string[] = [];
  for (const file of files) {
    try {
      const result = await importer.importMarkdown(arrangeNotes(await file.text()), {
        name: sourceNameFromFile(file.name),
        cardTypes,
      });
      created += result.feedItemsCreated;
      imported += 1;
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
  return { ok: failures.length === 0, message: parts.join(" "), feedItemsCreated: created };
}

import { RecallFeedError } from "@recallfeed/core";
import type { CardType, FeedItem, Note, Source } from "@recallfeed/core";
import { arrangeNotes } from "./arrange-notes";

/**
 * Editing and deleting notes from the feed.
 *
 * Note content is never changed in place (the shared schema keeps it immutable). An edit imports the
 * new text into the same category and then deletes the old note, which takes its cards and their
 * review history with it. So an edited note starts again at "Reviewed 0 times". Changing only the
 * heading keeps the note: the importer sees the same text and just renames it.
 */

/** The longest note text an edit accepts. The importer's own limit is 100 KB. */
export const MAX_EDIT_CHARS = 20_000;

/** The longest heading an edit accepts. */
export const MAX_EDIT_TITLE_CHARS = 200;

/** What editing and deleting need. Production passes the feed engine and the database queries. */
export type NoteEditor = {
  getCard(id: string): Promise<FeedItem | null>;
  getNote(id: string): Promise<Note | null>;
  getCardsOfNote(noteId: string): Promise<FeedItem[]>;
  getSource(id: string): Promise<Source | null>;
  importMarkdown(
    content: string,
    metadata: { name: string; cardTypes: readonly CardType[] },
  ): Promise<{ noteIds: string[]; feedItemIds: string[] }>;
  deleteNote(id: string): Promise<{ deleted: boolean; feedItemIds: string[] }>;
};

/** The note behind a card, for the edit box. */
export type NoteForEdit = { title: string; content: string; isHighlight: boolean };

/** What an edit did. */
export type NoteEditResult =
  | { ok: false; message: string }
  | {
      ok: true;
      message: string;
      /** The note the edited card came from. */
      noteId: string;
      /** Cards that no longer exist: the old note's cards when it was replaced, otherwise none. */
      removedCardIds: string[];
      /** Cards the import created, in the order the edited text holds them. */
      newCards: FeedItem[];
      /** The heading the old note has now, when it was kept (the text was unchanged). */
      keptTitle: string | null;
      kept: boolean;
      /** Each removed card's replacement for its picture link, or null when there is none. */
      moves: Map<string, string | null>;
    };

/** What a delete did. */
export type NoteDeleteResult =
  | { ok: false; message: string }
  | { ok: true; message: string; noteId: string; removedCardIds: string[] };

/**
 * The Markdown an edit imports: the heading as a `##` line, then the text, arranged like an upload so
 * a long edit is split into parts the same way.
 *
 * @param title - The heading, or empty for none.
 * @param content - The note text.
 * @returns The Markdown to import, or "" when nothing usable is left.
 */
export function editedMarkdown(title: string, content: string): string {
  const heading = title.replace(/\s+/g, " ").trim();
  return arrangeNotes(heading === "" ? content : `## ${heading}\n\n${content}`);
}

async function cardAndNote(editor: NoteEditor, cardId: string): Promise<{ card: FeedItem; note: Note } | null> {
  const card = await editor.getCard(cardId);
  if (!card) {
    return null;
  }
  const note = await editor.getNote(card.noteId);
  return note ? { card, note } : null;
}

/**
 * The note a card came from, for the edit box. A highlight card shows part of a note, so the box
 * edits the whole note.
 *
 * @param editor - The database lookups.
 * @param cardId - The card.
 * @returns The note's heading and text, or null when the card or note is gone.
 */
export async function noteForCard(editor: NoteEditor, cardId: string): Promise<NoteForEdit | null> {
  const found = await cardAndNote(editor, cardId);
  return found
    ? { title: found.note.title ?? "", content: found.note.content, isHighlight: found.card.cardType === "highlight" }
    : null;
}

/**
 * For each removed card, the new card of the same type to carry its picture: the first one, in the
 * edited text's order. A removed card with no new card of its type falls back to the first new
 * original card, then to null (the picture stays in the library).
 */
function planMoves(removed: readonly string[], oldCards: ReadonlyMap<string, CardType>, newCards: readonly FeedItem[]): Map<string, string | null> {
  const moves = new Map<string, string | null>();
  const firstOriginal = newCards.find((card) => card.cardType === "original")?.id ?? null;
  for (const id of removed) {
    const type = oldCards.get(id);
    moves.set(id, newCards.find((card) => card.cardType === type)?.id ?? firstOriginal);
  }
  return moves;
}

/**
 * Replaces the note behind a card with edited text.
 *
 * 1. Nothing changed: nothing is written.
 * 2. The new text is imported into the same category first, so a failed import loses nothing.
 * 3. If the import kept the old note (only the heading changed), that is the whole edit.
 * 4. Otherwise the old note is deleted, with its cards and review history.
 *
 * @param editor - The feed engine and database queries.
 * @param cardId - The card being edited.
 * @param input - The edited heading and text.
 * @param cardTypes - The card types to create, from `DEFAULT_CARD_TYPES`.
 * @returns What changed, or the message to show.
 */
export async function replaceNote(
  editor: NoteEditor,
  cardId: string,
  input: { title: string; content: string },
  cardTypes: readonly CardType[],
): Promise<NoteEditResult> {
  if (input.title.length > MAX_EDIT_TITLE_CHARS) {
    return { ok: false, message: `Keep the heading under ${MAX_EDIT_TITLE_CHARS} characters.` };
  }
  if (input.content.length > MAX_EDIT_CHARS) {
    return { ok: false, message: `Keep the note under ${MAX_EDIT_CHARS.toLocaleString("en-US")} characters.` };
  }
  if (input.content.trim() === "") {
    return { ok: false, message: "A note cannot be empty. Use Delete to remove it." };
  }
  const found = await cardAndNote(editor, cardId);
  if (!found) {
    return { ok: false, message: "This note is no longer in your feed. Reload the page." };
  }
  const { note } = found;
  const title = input.title.replace(/\s+/g, " ").trim();
  if (title === (note.title ?? "").trim() && input.content.trim() === note.content.trim()) {
    return { ok: true, message: "No changes to save.", noteId: note.id, removedCardIds: [], newCards: [], keptTitle: note.title, kept: true, moves: new Map() };
  }
  const source = await editor.getSource(note.sourceId);
  if (!source) {
    return { ok: false, message: "This note's category is gone. Reload the page." };
  }
  const markdown = editedMarkdown(title, input.content);
  if (markdown.trim() === "") {
    return { ok: false, message: "A note needs some words. Use Delete to remove it." };
  }

  // Read before anything changes, so each old card's picture can follow it to the new card of its type.
  const oldCardTypes = new Map((await editor.getCardsOfNote(note.id)).map((card) => [card.id, card.cardType]));
  let imported: { noteIds: string[]; feedItemIds: string[] };
  try {
    imported = await editor.importMarkdown(markdown, { name: source.name, cardTypes });
  } catch (error) {
    if (error instanceof RecallFeedError) {
      return { ok: false, message: `Not saved: ${error.message}.` };
    }
    console.error({ error: error instanceof Error ? error.name : "unknown", source: "reflection-feed", operation: "editNote" });
    return { ok: false, message: "Not saved: the note could not be stored. Your old note is unchanged." };
  }
  const newCards = (await Promise.all(imported.feedItemIds.map((id) => editor.getCard(id)))).filter(
    (card): card is FeedItem => card !== null,
  );

  if (imported.noteIds.includes(note.id)) {
    const kept = await editor.getNote(note.id);
    return {
      ok: true,
      message: newCards.length > 0 ? "Saved. The new part was added as its own card." : "Saved.",
      noteId: note.id,
      removedCardIds: [],
      newCards,
      keptTitle: kept?.title ?? title,
      kept: true,
      moves: new Map(),
    };
  }

  const deleted = await editor.deleteNote(note.id);
  const parts = imported.noteIds.length;
  return {
    ok: true,
    message:
      newCards.length === 0
        ? "Saved. That text was already another note in this category, so the two are now one."
        : parts > 1
          ? `Saved. It is long, so it is now ${parts} cards, like an upload. They start their review count again.`
          : "Saved. The edited note starts its review count again.",
    noteId: note.id,
    removedCardIds: deleted.feedItemIds,
    newCards,
    keptTitle: null,
    kept: false,
    moves: planMoves(deleted.feedItemIds, oldCardTypes, newCards),
  };
}

/**
 * Deletes the note behind a card, with all its cards and their review history. This cannot be undone.
 *
 * @param editor - The database queries.
 * @param cardId - The card the owner chose Delete on.
 * @returns What was removed, or the message to show.
 */
export async function deleteNoteForCard(editor: NoteEditor, cardId: string): Promise<NoteDeleteResult> {
  const card = await editor.getCard(cardId);
  if (!card) {
    return { ok: false, message: "This note is no longer in your feed. Reload the page." };
  }
  const deleted = await editor.deleteNote(card.noteId);
  if (!deleted.deleted) {
    return { ok: false, message: "This note was already deleted. Reload the page." };
  }
  return {
    ok: true,
    message: deleted.feedItemIds.length > 1 ? `Deleted the note and its ${deleted.feedItemIds.length} cards.` : "Deleted the note.",
    noteId: card.noteId,
    removedCardIds: deleted.feedItemIds,
  };
}

"use server";

import {
  deleteNote,
  deleteSource,
  getNoteById,
  getNotesBySourceId,
  getSourceById,
  isUuid,
  listFeedItemsByNote,
  listSources,
} from "@recallfeed/database";
import { DEFAULT_SNOOZE_HOURS, MAX_SOURCE_NAME_LENGTH, parseImportCardTypes } from "@recallfeed/feed-engine";
import { revalidatePath } from "next/cache";
import { requestFeed } from "../feed";
import type { RequestFeed } from "../feed";
import { MAX_FEED_PAGES, attachPictures, buildFeedBatch, countVisibleCards, displaySourceName, listSearchableCards } from "../feed-mix";
import { addedEntries, appendHistory, loadHistory } from "../note-history";
import type { HistoryEntry } from "../note-history";
import type { CardView, FeedSources } from "../feed-mix";
import { importNoteFiles, importPastedNotes, resolveCategory } from "../import-notes";
import type { UploadNotesState } from "../import-notes";
import { isCardId, parsePictureKey } from "../pictures";
import { attachStoredPicture, loadPictures, moveCardLinks, removeStoredPicture, unlinkStoredPicture } from "../picture-store";
import type { PictureChange, PictureLinks } from "../picture-store";
import { deleteNoteForCard, noteForCard, replaceNote } from "../note-edits";
import type { NoteEditor, NoteForEdit } from "../note-edits";
import { makeAiPictures, savePictures } from "../picture-uploads";
import type { PictureFormState } from "../picture-uploads";
import { MAX_SEARCH_LENGTH, cardName, searchCardsForPicture } from "../search";
import type { CardSearchHit } from "../search";

/**
 * The request's feed, after checking that the signed-in person is the owner.
 *
 * The Worker wrapper has already verified the Access token and the owner before any action runs. This
 * repeats the owner check so an action fails closed if it is ever reached another way. Next.js refuses
 * a Server Action whose Origin does not match the host, which covers cross-site requests.
 */
async function ownerFeed(): Promise<RequestFeed> {
  const feed = await requestFeed();
  const owner = feed.env.OWNER_EMAIL?.trim().toLowerCase() ?? "";
  if (owner === "" || feed.ownerEmail?.trim().toLowerCase() !== owner) {
    throw new Error("Unauthorized");
  }
  return feed;
}

/**
 * Marks one card reviewed and returns its new count. The page updates the count in place, so the feed
 * keeps its order and scroll position.
 *
 * @param id - The card's ID.
 * @returns The card's review count after this review.
 */
export async function reviewCard(id: string): Promise<{ reviewCount: number }> {
  const { engine } = await ownerFeed();
  if (typeof id !== "string" || id === "") {
    throw new Error("Invalid request");
  }
  const card = await engine.recordReview(id, "reviewed", { snoozeHours: DEFAULT_SNOOZE_HOURS });
  return { reviewCount: card.reviewCount };
}

/** The feed lookups a page or action needs. */
function feedSources(engine: RequestFeed["engine"], db: RequestFeed["db"]): FeedSources {
  return {
    listFeedItems: (options) => engine.listFeedItems(options),
    getSource: (id) => getSourceById(db, id),
    getNotes: (sourceId) => getNotesBySourceId(db, sourceId),
  };
}

/**
 * The next batch of cards while scrolling, in the same order as the first screen of this visit.
 * A keyword, when there is one, stays on the same tab as the first screen.
 *
 * @param category - The category being shown, or null for all.
 * @param seed - The visit's order, from the first screen.
 * @param offset - How many cards are already on screen.
 * @param query - The keyword, or empty for no search.
 * @returns The next cards; fewer than a batch, or none, at the end.
 */
export async function loadMoreCards(category: string | null, seed: number, offset: number, query = ""): Promise<CardView[]> {
  const { env, engine, db } = await ownerFeed();
  const validCategory =
    category === null || (typeof category === "string" && category.length <= MAX_SOURCE_NAME_LENGTH);
  const validSeed = Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32;
  const validOffset = Number.isInteger(offset) && offset >= 0 && offset <= MAX_FEED_PAGES * 50;
  const validQuery = typeof query === "string" && query.length <= MAX_SEARCH_LENGTH;
  if (!validCategory || !validSeed || !validOffset || !validQuery) {
    throw new Error("Invalid request");
  }
  const [batch, stored] = await Promise.all([
    buildFeedBatch(feedSources(engine, db), { category, seed, offset, query: query.trim() }),
    loadPictures(env.IMAGES),
  ]);
  return attachPictures(batch.cards, stored.pictures);
}

/**
 * Cards for the picture picker's keyword box. This searches every note, not the tab that is open,
 * and each result includes its category.
 *
 * @param query - The keyword.
 * @returns The matching cards, or none when the keyword is empty or too long.
 */
export async function findCards(query: string): Promise<CardSearchHit[]> {
  const { engine, db } = await ownerFeed();
  if (typeof query !== "string") {
    return [];
  }
  const needle = query.trim();
  if (needle === "" || needle.length > MAX_SEARCH_LENGTH) {
    return [];
  }
  return searchCardsForPicture(await listSearchableCards(feedSources(engine, db)), needle);
}

/**
 * Imports notes from the upload box, then refreshes the feed.
 *
 * The box sends either pasted text (`mode` = "paste", `text`) or files (`files`), plus a category:
 * `category` is an existing category, "use each file's name", or "new" with the name in `newCategory`.
 * Either way the notes are arranged into card-sized sections first. The card types come from
 * `DEFAULT_CARD_TYPES`, as they do for the API's import route.
 *
 * @param _previous - The form's previous state (unused).
 * @param formData - The submitted form.
 * @returns The message to show under the form.
 */
export async function uploadNotes(_previous: UploadNotesState, formData: FormData): Promise<UploadNotesState> {
  const { env, engine } = await ownerFeed();
  const cardTypes = parseImportCardTypes(env.DEFAULT_CARD_TYPES);
  const pasting = formData.get("mode") === "paste";
  const category = resolveCategory(formData.get("category"), formData.get("newCategory"), !pasting);
  if (!category.ok) {
    return { ok: false, message: category.message };
  }
  const result = pasting
    ? await importPastedNotes(engine, formData.get("text"), category.category ?? "", cardTypes)
    : await importNoteFiles(engine, formData.getAll("files"), cardTypes, category.category);
  await recordHistory(env.IMAGES, addedEntries(result.imported, new Date()));
  if (result.feedItemsCreated > 0) {
    revalidatePath("/");
  }
  return { ok: result.ok, message: result.message };
}

/**
 * Saves uploaded pictures into the library, with no card picked. The form sends `pictures` (already
 * shrunk by the browser). A category or heading on the form is ignored: the picture does not jump
 * onto a card.
 *
 * @param _previous - The form's previous state (unused).
 * @param formData - The submitted form.
 * @returns The message to show under the form, and the keys just saved.
 */
export async function addPictures(_previous: PictureFormState, formData: FormData): Promise<PictureFormState> {
  const { env } = await ownerFeed();
  if (!env.IMAGES) {
    return { ok: false, message: "Pictures are not set up yet: the picture bucket is not connected.", keys: [] };
  }
  const result = await savePictures(env.IMAGES, formData.getAll("pictures"), { category: null, heading: null });
  return { ok: result.ok, message: result.message, keys: result.keys };
}

/**
 * Makes a few calm pictures for one category with Workers AI and saves them in the library, unattached.
 * The model request is unchanged: the category only chooses the scene.
 *
 * @param _previous - The form's previous state (unused).
 * @param formData - The submitted form: `category` is an existing category's stored name.
 * @returns The message to show under the form, and the keys just saved.
 */
export async function generatePictures(_previous: PictureFormState, formData: FormData): Promise<PictureFormState> {
  const { env } = await ownerFeed();
  if (!env.IMAGES || !env.AI) {
    return { ok: false, message: "AI pictures are not set up yet: the picture bucket or Workers AI is not connected.", keys: [] };
  }
  const category = formData.get("category");
  if (typeof category !== "string" || category.trim() === "" || category.length > MAX_SOURCE_NAME_LENGTH) {
    return { ok: false, message: "Choose a category to make pictures for.", keys: [] };
  }
  const result = await makeAiPictures(env.AI, env.IMAGES, category, displaySourceName(category));
  return { ok: result.ok, message: result.message, keys: result.keys };
}

/** Names for the cards a picture is already on, so a refusal can say which ones. */
async function cardNames(sources: FeedSources): Promise<Map<string, string>> {
  const notes = await listSearchableCards(sources);
  return new Map(notes.map((note) => [note.id, cardName({ noteTitle: note.noteTitle, content: note.content }, note.categoryLabel)]));
}

function refused(message: string): PictureChange {
  return { ok: false, message, pictureKey: null, cardIds: [], unlinkedKeys: [] };
}

/**
 * Puts a library picture on a card. The card keeps one picture: a different one already there is
 * swapped off, and the file stays in the library. A third card is refused with the names of the cards
 * that already have the picture.
 *
 * @param pictureKey - The picture's storage key.
 * @param cardId - The card's id.
 * @returns What changed, including the refusal message when the picture is already on two cards.
 */
export async function attachCardPicture(pictureKey: string, cardId: string): Promise<PictureChange> {
  const { env, engine, db } = await ownerFeed();
  if (!env.IMAGES || typeof pictureKey !== "string" || parsePictureKey(pictureKey) === null || !isCardId(cardId)) {
    return refused("That picture or card was not found.");
  }
  const sources = feedSources(engine, db);
  const [stored, names] = await Promise.all([loadPictures(env.IMAGES), cardNames(sources)]);
  if (!names.has(cardId)) {
    return refused("That card was not found.");
  }
  return attachStoredPicture(env.IMAGES, stored.pictures, pictureKey, cardId, names);
}

/**
 * Takes the picture off one card. The file stays in the library.
 *
 * @param cardId - The card's id.
 * @returns What changed.
 */
export async function removeCardPicture(cardId: string): Promise<PictureChange> {
  const { env } = await ownerFeed();
  if (!env.IMAGES || !isCardId(cardId)) {
    return refused("That card was not found.");
  }
  const stored = await loadPictures(env.IMAGES);
  return unlinkStoredPicture(env.IMAGES, stored.pictures, cardId);
}

/**
 * Deletes a picture from the library after the page has asked for confirmation. The file and every
 * link go with the object. There is no separate picture database to clean.
 *
 * @param pictureKey - The picture's storage key.
 * @returns What changed.
 */
export async function deleteLibraryPicture(pictureKey: string): Promise<PictureChange> {
  const { env } = await ownerFeed();
  if (!env.IMAGES || typeof pictureKey !== "string") {
    return refused("That picture is not in the library.");
  }
  return removeStoredPicture(env.IMAGES, pictureKey);
}

/** The database lookups and writes that editing and deleting notes use. */
function noteEditor(engine: RequestFeed["engine"], db: RequestFeed["db"]): NoteEditor {
  return {
    getCard: (id) => engine.getFeedItem(id, { isPublicRequest: false }),
    getNote: (id) => getNoteById(db, id),
    getCardsOfNote: (noteId) => listFeedItemsByNote(db, noteId),
    getSource: (id) => getSourceById(db, id),
    importMarkdown: (content, metadata) => engine.importMarkdown(content, metadata),
    deleteNote: (id) => deleteNote(db, id),
  };
}

/** What the feed needs after an edit or delete, to update in place without a new shuffle. */
export type NoteChange = {
  ok: boolean;
  message: string;
  /** The note the card came from. Empty when nothing changed. */
  noteId: string;
  /** Cards to take off the page. */
  removedCardIds: string[];
  /** Cards to put where the first removed card was (or after the kept note's cards). */
  newCards: CardView[];
  /** The kept note's new heading, for its cards still on the page. */
  keptTitle: string | null;
  /** Pictures whose card links changed. */
  links: PictureLinks[];
};

function failed(message: string): NoteChange {
  return { ok: false, message, noteId: "", removedCardIds: [], newCards: [], keptTitle: null, links: [] };
}

/**
 * The note behind a card, for the edit box.
 *
 * @param cardId - The card's id.
 * @returns The heading and text, or null when the card is gone.
 */
export async function loadNoteForEdit(cardId: string): Promise<NoteForEdit | null> {
  const { engine, db } = await ownerFeed();
  if (!isCardId(cardId)) {
    return null;
  }
  return noteForCard(noteEditor(engine, db), cardId);
}

/**
 * Saves an edited note. The new text is imported into the same category, then the old note is deleted
 * with its cards and review history (unless only the heading changed). Pictures on the old cards move
 * to the new cards. The page is not refreshed, so the feed keeps its order.
 *
 * @param cardId - The card being edited.
 * @param title - The edited heading.
 * @param content - The edited text.
 * @returns What changed, for the page to apply.
 */
export async function saveNoteEdit(cardId: string, title: string, content: string): Promise<NoteChange> {
  const { env, engine, db } = await ownerFeed();
  if (!isCardId(cardId) || typeof title !== "string" || typeof content !== "string") {
    return failed("That note was not found.");
  }
  const result = await replaceNote(noteEditor(engine, db), cardId, { title, content }, parseImportCardTypes(env.DEFAULT_CARD_TYPES));
  if (!result.ok) {
    return failed(result.message);
  }
  let links: PictureLinks[] = [];
  if (env.IMAGES && result.moves.size > 0) {
    links = await moveCardLinks(env.IMAGES, (await loadPictures(env.IMAGES)).pictures, result.moves);
  }
  const first = result.newCards[0];
  const source = first ? await getSourceById(db, first.sourceId) : null;
  const titles = new Map((first ? await getNotesBySourceId(db, first.sourceId) : []).map((note) => [note.id, note.title]));
  const newCards: CardView[] = result.newCards.map((card) => {
    const picture = links.find((link) => link.cardIds.includes(card.id));
    return {
      id: card.id,
      noteId: card.noteId,
      cardType: card.cardType,
      content: card.content,
      reviewCount: card.reviewCount,
      sourceName: displaySourceName(source?.name ?? ""),
      noteTitle: titles.get(card.noteId) ?? null,
      pictureUrl: picture ? `/media/${picture.key}` : null,
    };
  });
  return {
    ok: true,
    message: result.message,
    noteId: result.noteId,
    removedCardIds: result.removedCardIds,
    newCards,
    keptTitle: result.kept ? result.keptTitle : null,
    links,
  };
}

/**
 * Deletes the note behind a card, with all its cards and their review history, after the page asked
 * for confirmation. Pictures on those cards stay in the library with no card picked.
 *
 * @param cardId - The card the owner chose Delete on.
 * @returns What changed, for the page to apply.
 */
export async function deleteCardNote(cardId: string): Promise<NoteChange> {
  const { env, engine, db } = await ownerFeed();
  if (!isCardId(cardId)) {
    return failed("That note was not found.");
  }
  const result = await deleteNoteForCard(noteEditor(engine, db), cardId);
  if (!result.ok) {
    return failed(result.message);
  }
  let links: PictureLinks[] = [];
  if (env.IMAGES && result.removedCardIds.length > 0) {
    const moves = new Map<string, string | null>(result.removedCardIds.map((id) => [id, null]));
    links = await moveCardLinks(env.IMAGES, (await loadPictures(env.IMAGES)).pictures, moves);
  }
  return {
    ok: true,
    message: result.message,
    noteId: result.noteId,
    removedCardIds: result.removedCardIds,
    newCards: [],
    keptTitle: null,
    links,
  };
}

/**
 * Adds lines to the notes history. The history is a convenience: if it cannot be written, the import or
 * delete that already happened still stands, so the failure is logged and not shown.
 */
async function recordHistory(bucket: RequestFeed["env"]["IMAGES"], entries: HistoryEntry[]): Promise<void> {
  if (!bucket || entries.length === 0) {
    return;
  }
  try {
    await appendHistory(bucket, entries);
  } catch (error) {
    console.error({ error: error instanceof Error ? error.name : "unknown", source: "reflection-feed", operation: "recordHistory" });
  }
}

/** One category in the notes history. */
export type CategorySummary = {
  id: string;
  /** The stored name. */
  name: string;
  /** The name as shown on tags. */
  label: string;
  /** Visible cards (snoozed ones are not counted). */
  cards: number;
  /** When the category was first added, as an ISO time. */
  addedAt: string;
  /** When notes were last added to it, as an ISO time, or null. */
  lastAddedAt: string | null;
};

/** What the notes history shows. */
export type NotesHistory = {
  categories: CategorySummary[];
  /** Uploads, pastes and deleted categories, newest first, with each category's label. */
  entries: (HistoryEntry & { label: string })[];
};

/**
 * The notes history: every category with its card count and dates, and the log of uploads, pastes and
 * deleted categories. Loaded only when the History tab is opened.
 *
 * @returns The categories, oldest first, and the log, newest first.
 */
export async function loadNotesHistory(): Promise<NotesHistory> {
  const { env, engine, db } = await ownerFeed();
  const [sources, counts, entries] = await Promise.all([
    listSources(db),
    countVisibleCards(feedSources(engine, db)),
    loadHistory(env.IMAGES),
  ]);
  return {
    categories: sources.map((source) => ({
      id: source.id,
      name: source.name,
      label: displaySourceName(source.name),
      cards: counts.get(source.id) ?? 0,
      addedAt: source.createdAt.toISOString(),
      lastAddedAt: source.lastSyncedAt?.toISOString() ?? null,
    })),
    entries: entries.map((entry) => ({ ...entry, label: displaySourceName(entry.category) })),
  };
}

/**
 * Deletes a whole category after the page asked for confirmation: the category, every note in it,
 * their cards and their review history. This cannot be undone. Pictures on those cards stay in the
 * library with no card picked. The page then refreshes itself so the tags and the feed drop the category.
 *
 * @param sourceId - The category's id, from the notes history.
 * @returns The message to show, and the pictures whose links changed.
 */
export async function deleteCategory(sourceId: string): Promise<{ ok: boolean; message: string; links: PictureLinks[] }> {
  const { env, db } = await ownerFeed();
  if (typeof sourceId !== "string" || !isUuid(sourceId)) {
    return { ok: false, message: "That category was not found.", links: [] };
  }
  const source = await getSourceById(db, sourceId);
  if (!source) {
    return { ok: false, message: "That category was already deleted.", links: [] };
  }
  const deleted = await deleteSource(db, sourceId);
  if (!deleted.deleted) {
    return { ok: false, message: "That category was already deleted.", links: [] };
  }
  let links: PictureLinks[] = [];
  if (env.IMAGES && deleted.feedItemIds.length > 0) {
    const moves = new Map<string, string | null>(deleted.feedItemIds.map((id) => [id, null]));
    links = await moveCardLinks(env.IMAGES, (await loadPictures(env.IMAGES)).pictures, moves);
  }
  await recordHistory(env.IMAGES, [
    { at: new Date().toISOString(), action: "deleted", file: null, category: source.name, cards: deleted.feedItemIds.length },
  ]);
  const count = deleted.feedItemIds.length;
  return {
    ok: true,
    message: `Deleted ${displaySourceName(source.name)} and its ${count} ${count === 1 ? "card" : "cards"}.`,
    links,
  };
}

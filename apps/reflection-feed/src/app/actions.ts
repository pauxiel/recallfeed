"use server";

import { getNotesBySourceId, getSourceById } from "@recallfeed/database";
import { DEFAULT_SNOOZE_HOURS, MAX_SOURCE_NAME_LENGTH, parseImportCardTypes } from "@recallfeed/feed-engine";
import { revalidatePath } from "next/cache";
import { requestFeed } from "../feed";
import type { RequestFeed } from "../feed";
import { MAX_FEED_PAGES, buildFeedBatch } from "../feed-mix";
import type { CardView } from "../feed-mix";
import { importNoteFiles, importPastedNotes, resolveCategory } from "../import-notes";
import type { UploadNotesState } from "../import-notes";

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

/**
 * The next batch of cards while scrolling, in the same order as the first screen of this visit.
 *
 * @param category - The category being shown, or null for all.
 * @param seed - The visit's order, from the first screen.
 * @param offset - How many cards are already on screen.
 * @returns The next cards; fewer than a batch, or none, at the end.
 */
export async function loadMoreCards(category: string | null, seed: number, offset: number): Promise<CardView[]> {
  const { engine, db } = await ownerFeed();
  const validCategory =
    category === null || (typeof category === "string" && category.length <= MAX_SOURCE_NAME_LENGTH);
  const validSeed = Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32;
  const validOffset = Number.isInteger(offset) && offset >= 0 && offset <= MAX_FEED_PAGES * 50;
  if (!validCategory || !validSeed || !validOffset) {
    throw new Error("Invalid request");
  }
  const batch = await buildFeedBatch(
    {
      listFeedItems: (options) => engine.listFeedItems(options),
      getSource: (id) => getSourceById(db, id),
      getNotes: (sourceId) => getNotesBySourceId(db, sourceId),
    },
    { category, seed, offset },
  );
  return batch.cards;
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
  if (result.feedItemsCreated > 0) {
    revalidatePath("/");
  }
  return { ok: result.ok, message: result.message };
}

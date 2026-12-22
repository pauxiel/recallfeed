"use server";

import { DEFAULT_SNOOZE_HOURS, parseImportCardTypes } from "@recallfeed/feed-engine";
import { revalidatePath } from "next/cache";
import { requestFeed } from "../feed";
import { importNoteFiles } from "../import-notes";
import type { UploadNotesState } from "../import-notes";

/**
 * Marks one card reviewed, then refreshes the feed.
 *
 * The Worker wrapper has already verified the Access token and the owner before this runs. This repeats
 * the owner check so the action fails closed if it is ever reached another way. Next.js refuses a
 * Server Action whose Origin does not match the host, which covers cross-site requests.
 *
 * @param formData - The submitted form: `id` is the card's ID.
 */
export async function markReviewed(formData: FormData): Promise<void> {
  const { env, ownerEmail, engine } = await requestFeed();
  const owner = env.OWNER_EMAIL?.trim().toLowerCase() ?? "";
  if (owner === "" || ownerEmail?.trim().toLowerCase() !== owner) {
    throw new Error("Unauthorized");
  }
  const id = formData.get("id");
  if (typeof id !== "string" || id === "") {
    throw new Error("Invalid request");
  }
  await engine.recordReview(id, "reviewed", { snoozeHours: DEFAULT_SNOOZE_HOURS });
  revalidatePath("/");
}

/**
 * Imports uploaded Markdown files into the feed, then refreshes it.
 *
 * Same protections as {@link markReviewed}: the Worker wrapper has verified the owner, this repeats the
 * owner check, and Next.js refuses a cross-site Server Action. The card types come from
 * `DEFAULT_CARD_TYPES`, as they do for the API's import route.
 *
 * @param _previous - The form's previous state (unused).
 * @param formData - The submitted form: `files` holds the Markdown files.
 * @returns The message to show under the form.
 */
export async function uploadNotes(_previous: UploadNotesState, formData: FormData): Promise<UploadNotesState> {
  const { env, ownerEmail, engine } = await requestFeed();
  const owner = env.OWNER_EMAIL?.trim().toLowerCase() ?? "";
  if (owner === "" || ownerEmail?.trim().toLowerCase() !== owner) {
    throw new Error("Unauthorized");
  }
  const result = await importNoteFiles(engine, formData.getAll("files"), parseImportCardTypes(env.DEFAULT_CARD_TYPES));
  if (result.feedItemsCreated > 0) {
    revalidatePath("/");
  }
  return { ok: result.ok, message: result.message };
}

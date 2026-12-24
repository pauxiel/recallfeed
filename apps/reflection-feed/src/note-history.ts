import type { ImportRecord } from "./import-notes";

/**
 * The notes history: a short log of what was added and which categories were deleted.
 *
 * It is one small JSON file in this app's private R2 bucket, beside the pictures. It holds only file
 * names, category names, card counts and times, never note text. The `/media/` route serves picture
 * keys only, so the log is never served directly. Without a bucket nothing is recorded.
 */

/** Where the log is kept. */
export const HISTORY_KEY = "history/notes.json";

/** The most entries kept. Older ones drop off. */
export const MAX_HISTORY_ENTRIES = 200;

/** One line of the history. */
export type HistoryEntry = {
  /** When it happened, as an ISO time. */
  at: string;
  /** `added` for an upload or paste, `deleted` for a deleted category. */
  action: "added" | "deleted";
  /** The uploaded file's name, or null for pasted notes and deletes. */
  file: string | null;
  /** The stored category name. */
  category: string;
  /** Cards added, or cards deleted with the category. */
  cards: number;
};

/** The part of an R2 bucket the history uses. `R2Bucket` satisfies it. */
export type HistoryBucket = {
  get(key: string): Promise<{ text(): Promise<string> } | null>;
  put(key: string, value: string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
};

function isEntry(value: unknown): value is HistoryEntry {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.at === "string" &&
    !Number.isNaN(Date.parse(entry.at)) &&
    (entry.action === "added" || entry.action === "deleted") &&
    (entry.file === null || typeof entry.file === "string") &&
    typeof entry.category === "string" &&
    typeof entry.cards === "number" &&
    Number.isInteger(entry.cards) &&
    entry.cards >= 0
  );
}

/**
 * Reads the stored log. A missing or broken file is an empty history, and broken entries are skipped.
 *
 * @param text - The file's text, or null when there is none.
 * @returns The entries, newest first.
 */
export function parseHistory(text: string | null): HistoryEntry[] {
  if (text === null) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? parsed.filter(isEntry).slice(0, MAX_HISTORY_ENTRIES) : [];
  } catch {
    return [];
  }
}

/**
 * The history, newest first.
 *
 * @param bucket - The R2 bucket, if bound.
 * @returns The entries; none without a bucket.
 */
export async function loadHistory(bucket: HistoryBucket | undefined): Promise<HistoryEntry[]> {
  if (!bucket) {
    return [];
  }
  const object = await bucket.get(HISTORY_KEY);
  return parseHistory(object ? await object.text() : null);
}

/**
 * Adds entries to the front of the log and keeps the newest {@link MAX_HISTORY_ENTRIES}.
 *
 * @param bucket - The R2 bucket.
 * @param entries - The new entries, in the order they happened.
 * @returns The log after the change.
 */
export async function appendHistory(bucket: HistoryBucket, entries: readonly HistoryEntry[]): Promise<HistoryEntry[]> {
  if (entries.length === 0) {
    return loadHistory(bucket);
  }
  const next = [...[...entries].reverse(), ...(await loadHistory(bucket))].slice(0, MAX_HISTORY_ENTRIES);
  await bucket.put(HISTORY_KEY, JSON.stringify(next), { httpMetadata: { contentType: "application/json" } });
  return next;
}

/**
 * History entries for imported files or pastes.
 *
 * @param records - What the import recorded.
 * @param now - The time to stamp.
 * @returns One `added` entry per record.
 */
export function addedEntries(records: readonly ImportRecord[], now: Date): HistoryEntry[] {
  return records.map((record) => ({
    at: now.toISOString(),
    action: "added",
    file: record.file,
    category: record.category,
    cards: record.cards,
  }));
}

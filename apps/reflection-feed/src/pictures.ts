/**
 * Pictures on cards: how they are named in storage and which card shows which picture.
 *
 * A picture is stored under `pictures/<category>/<heading>/<id>.<ext>`:
 * - `<category>` is the category's compact name ("easypeasynotes" for "Easypeasy notes"), or
 *   {@link ANYWHERE} for a picture that may go on any card.
 * - `<heading>` is the compact heading it belongs to ("wordfornewseason"), or {@link ANY_HEADING}.
 * - `<id>` is random, starting with `ai-` for a picture made by Workers AI.
 *
 * Compact names keep only lower-case letters and digits, so "Watchman Nee", "watchman-nee" and
 * "watchmannee" are the same category, and "(part 2 of 3)" is ignored on headings.
 */

/** The storage prefix every picture lives under. */
export const PICTURE_PREFIX = "pictures/";

/** The category segment for pictures that may go on any card. */
export const ANYWHERE = "_any";

/** The heading segment for pictures that belong to a whole category. */
export const ANY_HEADING = "_";

/** Roughly this share of cards (in percent) shows a category or "anywhere" picture. */
export const PICTURE_SHARE = 65;

/** The image types accepted for upload and served back. */
export const PICTURE_TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;

/** One stored picture. */
export type Picture = { key: string; category: string; heading: string; isAi: boolean };

/** Per-category picture settings, kept in the bucket beside the pictures. */
export type PictureSettings = {
  /** Compact category names that use only their own pictures, never "anywhere" ones. */
  onlyOwn: string[];
};

const KEY_PATTERN = /^pictures\/([a-z0-9]+|_any)\/([a-z0-9]+|_)\/((?:ai-)?[a-z0-9-]{8,64})\.(jpg|png|webp)$/;
const PART_SUFFIX = /\s*\(part \d+ of \d+\)\s*$/i;

/**
 * A name reduced to lower-case letters and digits, for matching categories and headings.
 *
 * @param name - A category or heading as written.
 * @returns The compact form; empty when nothing is left.
 */
export function compactName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(PART_SUFFIX, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 80);
}

/**
 * The storage key for a new picture.
 *
 * @param target - The category (null for anywhere) and heading (null for the whole category).
 * @param id - A random id, for example from `crypto.randomUUID()`; "ai-" first for AI pictures.
 * @param ext - The file type.
 * @returns The key, or null when the category or heading has no usable letters.
 */
export function pictureKey(
  target: { category: string | null; heading: string | null },
  id: string,
  ext: keyof typeof PICTURE_TYPES,
): string | null {
  const category = target.category === null ? ANYWHERE : compactName(target.category);
  const heading = target.heading === null || target.heading.trim() === "" ? ANY_HEADING : compactName(target.heading);
  if (category === "" || heading === "") {
    return null;
  }
  const key = `${PICTURE_PREFIX}${category}/${heading}/${id.toLowerCase()}.${ext}`;
  return KEY_PATTERN.test(key) ? key : null;
}

/**
 * Reads a storage key back into a picture. Anything that does not look exactly like a picture key
 * (another prefix, path tricks, odd characters) is rejected, which also keeps the picture route safe.
 *
 * @param key - The storage key.
 * @returns The picture, or null.
 */
export function parsePictureKey(key: string): Picture | null {
  const match = KEY_PATTERN.exec(key);
  if (!match?.[1] || !match[2] || !match[3]) {
    return null;
  }
  return { key, category: match[1], heading: match[2], isAi: match[3].startsWith("ai-") };
}

/** The content type for a picture key's extension. */
export function pictureContentType(key: string): string {
  const ext = key.slice(key.lastIndexOf(".") + 1) as keyof typeof PICTURE_TYPES;
  return PICTURE_TYPES[ext] ?? "application/octet-stream";
}

/** A stable number from a string (FNV-1a), so a card keeps its picture between visits. */
function stableHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

function pick(pool: readonly Picture[], seed: string): Picture | null {
  if (pool.length === 0) {
    return null;
  }
  return pool[stableHash(seed) % pool.length] ?? null;
}

/**
 * The picture a card shows, if any.
 *
 * 1. A picture made for the card's heading always shows.
 * 2. Otherwise about {@link PICTURE_SHARE}% of cards show one, chosen from the category's pictures
 *    (all of them, including ones made for other headings and AI ones), plus the "anywhere" pictures
 *    unless the category is set to use only its own.
 * 3. The choice depends only on the card and the pictures, so a card keeps its picture between visits.
 *
 * @param card - The card's id, category and heading.
 * @param pictures - Every stored picture.
 * @param settings - Per-category settings.
 * @returns The picture's storage key, or null for no picture.
 */
export function pictureForCard(
  card: { id: string; category: string; heading: string | null },
  pictures: readonly Picture[],
  settings: PictureSettings,
): string | null {
  const category = compactName(card.category);
  const heading = card.heading === null ? "" : compactName(card.heading);
  const own = pictures.filter((picture) => picture.category === category);

  if (heading !== "") {
    const exact = pick(
      own.filter((picture) => picture.heading === heading),
      card.id,
    );
    if (exact) {
      return exact.key;
    }
  }
  if (stableHash(`share:${card.id}`) % 100 >= PICTURE_SHARE) {
    return null;
  }
  const anywhere = settings.onlyOwn.includes(category)
    ? []
    : pictures.filter((picture) => picture.category === ANYWHERE);
  return pick([...own, ...anywhere], card.id)?.key ?? null;
}

/**
 * Reads the settings file's text, keeping only well-formed entries. A missing or broken file means
 * no special settings.
 *
 * @param text - The file's contents, or null when there is none.
 * @returns The settings.
 */
export function parsePictureSettings(text: string | null): PictureSettings {
  if (text === null) {
    return { onlyOwn: [] };
  }
  try {
    const parsed: unknown = JSON.parse(text);
    const list = (parsed as { onlyOwn?: unknown }).onlyOwn;
    return {
      onlyOwn: Array.isArray(list)
        ? [...new Set(list.filter((entry): entry is string => typeof entry === "string").map(compactName).filter(Boolean))]
        : [],
    };
  } catch {
    return { onlyOwn: [] };
  }
}

/**
 * Pictures on cards: how they are named in storage, and which card may show which picture.
 *
 * A picture is stored under `pictures/<category>/<heading>/<id>.<ext>`. The category and heading in
 * that path are only a filing name. They do not put the picture on a card. A picture shows only when
 * its stored link names the card, and only on two cards at most. Category-wide pictures, and heading
 * pictures that used to cover more than two cards, stay in the library with no card picked. Nothing
 * here chooses two cards for them.
 *
 * The links live in the picture object's own metadata, in this app's private bucket. Deleting the
 * object removes the file and every link. There is no separate picture database.
 *
 * Compact names keep only lower-case letters and digits, so "Watchman Nee", "watchman-nee" and
 * "watchmannee" are the same category, and "(part 2 of 3)" is ignored on headings.
 */

/** The storage prefix every picture lives under. */
export const PICTURE_PREFIX = "pictures/";

/** The category segment for pictures that are not filed under one category. */
export const ANYWHERE = "_any";

/** The heading segment for pictures that are not filed under one heading. */
export const ANY_HEADING = "_";

/** How many cards one picture may be on. A third card is refused. */
export const MAX_PICTURE_CARDS = 2;

/** The library label for a picture that has not been put on a card. */
export const NO_CARD_PICKED_LABEL = "No card picked yet";

/** The picture-object metadata key that holds the linked card ids, comma-separated. */
export const CARD_LINKS_METADATA = "cards";

/** The image types accepted for upload and served back. */
export const PICTURE_TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;

/** One stored picture, as read from its key. Links are not part of the key. */
export type Picture = { key: string; category: string; heading: string; isAi: boolean };

/** A stored picture plus the cards it was explicitly put on. */
export type LinkedPicture = Picture & { cardIds: string[] };

/** Per-category picture settings, kept in the bucket beside the pictures. Display no longer reads them. */
export type PictureSettings = {
  /** Compact category names that use only their own pictures, never "anywhere" ones. */
  onlyOwn: string[];
};

const KEY_PATTERN = /^pictures\/([a-z0-9]+|_any)\/([a-z0-9]+|_)\/((?:ai-)?[a-z0-9-]{8,64})\.(jpg|png|webp)$/;
const CARD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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

/** True for a feed-card id. Links store only these, so a bad value cannot become a card. */
export function isCardId(value: string): boolean {
  return CARD_ID.test(value);
}

/**
 * The card ids stored on a picture. Missing or broken metadata means no card was picked. More than
 * {@link MAX_PICTURE_CARDS} ids are kept so a later unlink can still see them, but display treats a
 * picture over the cap as unattached rather than guessing which cards to keep.
 *
 * @param metadata - The picture object's custom metadata, if any.
 * @returns The card ids, in stored order, without duplicates.
 */
export function cardIdsFromMetadata(metadata: Readonly<Record<string, string>> | undefined): string[] {
  const raw = metadata?.[CARD_LINKS_METADATA] ?? "";
  const ids = raw
    .split(",")
    .map((part) => part.trim())
    .filter(isCardId);
  return [...new Set(ids)];
}

/**
 * Metadata for a picture's card links. An empty list clears the key, so an unlinked picture has no
 * card stored on it.
 *
 * @param cardIds - The cards the picture should be on.
 * @returns The metadata to write with the object.
 */
export function metadataForCardIds(cardIds: readonly string[]): Record<string, string> {
  const ids = cardIds.filter(isCardId);
  return ids.length === 0 ? {} : { [CARD_LINKS_METADATA]: ids.join(",") };
}

/**
 * The library label for a picture: {@link NO_CARD_PICKED_LABEL} when no card was picked, otherwise
 * the names of the cards it is on.
 *
 * @param cardIds - The picture's linked cards.
 * @param nameOf - The name of a card id. An unknown id is called "a card".
 * @returns The label.
 */
export function libraryLabel(cardIds: readonly string[], nameOf: (cardId: string) => string): string {
  if (cardIds.length === 0 || cardIds.length > MAX_PICTURE_CARDS) {
    return NO_CARD_PICKED_LABEL;
  }
  return cardIds
    .map((id) => {
      const name = nameOf(id).trim();
      return name === "" ? "a card" : name;
    })
    .join(", ");
}

/**
 * The picture a card shows. Only an explicit link counts. A matching category or heading in the
 * storage key does not.
 *
 * @param cardId - The card's id.
 * @param pictures - Stored pictures and their links.
 * @returns The picture key, or null when none is attached, or when a picture is over the two-card cap.
 */
export function pictureForLinkedCard(
  cardId: string,
  pictures: readonly { key: string; cardIds: readonly string[] }[],
): string | null {
  const match = pictures.find((picture) => picture.cardIds.length <= MAX_PICTURE_CARDS && picture.cardIds.includes(cardId));
  return match?.key ?? null;
}

/**
 * The refusal shown when a picture is already on two cards. The older cards are named and kept.
 *
 * @param names - The names of the cards that already have the picture, in link order.
 * @returns The message.
 */
export function cardsAlreadyUsingPicture(names: readonly string[]): string {
  const quoted = names.map((name) => `"${name}"`);
  if (quoted.length === 0) {
    return "That picture is already on two cards. It was not added to another card.";
  }
  if (quoted.length === 1) {
    return `That picture is already on ${quoted[0]}. It was not added to another card.`;
  }
  const leading = quoted.slice(0, -1).join(", ");
  return `That picture is already on ${leading} and ${quoted[quoted.length - 1]}. It was not added to another card.`;
}

/** The result of deciding whether a picture may gain a card. `cardIds` is the list to store. */
export type AttachPlan =
  | { ok: true; cardIds: string[] }
  | { ok: false; message: string; cardIds: string[] };

/**
 * Decides whether a picture may be put on a card. A third card is refused, and the cards it already
 * has are left exactly as they are.
 *
 * @param cardIds - The cards the picture is on now. Not modified.
 * @param cardId - The card to add.
 * @param names - Names for the refusal message.
 * @returns The plan. On refusal, `cardIds` is a copy of the current list.
 */
export function planPictureAttach(
  cardIds: readonly string[],
  cardId: string,
  names: ReadonlyMap<string, string>,
): AttachPlan {
  const current = [...cardIds];
  if (current.includes(cardId)) {
    return { ok: true, cardIds: current };
  }
  if (current.length >= MAX_PICTURE_CARDS) {
    const named = current.map((id) => {
      const name = names.get(id)?.trim() ?? "";
      return name === "" ? "a card" : name;
    });
    return { ok: false, message: cardsAlreadyUsingPicture(named), cardIds: current };
  }
  return { ok: true, cardIds: [...current, cardId] };
}

/**
 * The card list after taking one card off a picture. The file is not involved: this only drops the link.
 *
 * @param cardIds - The cards the picture is on now. Not modified.
 * @param cardId - The card to remove.
 * @returns The remaining cards.
 */
export function planPictureUnlink(cardIds: readonly string[], cardId: string): string[] {
  return cardIds.filter((id) => id !== cardId);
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

/**
 * A picture's card list after some cards were replaced or deleted. A card mapped to another card
 * moves there; a card mapped to null is dropped. Duplicates are removed, so the list never grows past
 * what it was, and the two-card cap still holds.
 *
 * @param cardIds - The cards the picture is on now. Not modified.
 * @param moves - Old card id to its replacement, or to null when the card is gone with no replacement.
 * @returns The new list, or null when none of the picture's cards moved.
 */
export function planCardMoves(cardIds: readonly string[], moves: ReadonlyMap<string, string | null>): string[] | null {
  if (!cardIds.some((id) => moves.has(id))) {
    return null;
  }
  const next: string[] = [];
  for (const id of cardIds) {
    const target = moves.has(id) ? moves.get(id) : id;
    if (target && !next.includes(target)) {
      next.push(target);
    }
  }
  return next;
}

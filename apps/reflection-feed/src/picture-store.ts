import {
  PICTURE_PREFIX,
  cardIdsFromMetadata,
  metadataForCardIds,
  parsePictureKey,
  parsePictureSettings,
  pictureContentType,
  planCardMoves,
  planPictureAttach,
  planPictureUnlink,
} from "./pictures";
import type { LinkedPicture, PictureSettings } from "./pictures";

/** Where the per-category picture settings are kept, beside the pictures in the same bucket. */
export const SETTINGS_KEY = "settings/pictures.json";

/** The most pictures read per visit. Each list call returns up to 1,000. */
export const MAX_LISTED_PICTURES = 3000;

/** One listed object. Card links, when present, are in `customMetadata`. */
export type PictureObject = {
  key: string;
  customMetadata?: Readonly<Record<string, string>>;
};

/** A stored object the picture store can read back. `R2ObjectBody` satisfies it. */
export type PictureBody = {
  body: ReadableStream;
  size: number;
  customMetadata?: Readonly<Record<string, string>>;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
};

/**
 * The part of an R2 bucket the picture store uses. `R2Bucket` satisfies it. Card links are metadata
 * on the picture object, so deleting the object removes the file and every link. There is no second
 * store to clean.
 */
export type PictureBucket = {
  list(options: {
    prefix: string;
    cursor?: string;
    limit?: number;
    include?: ("httpMetadata" | "customMetadata")[];
  }): Promise<{
    objects: PictureObject[];
    truncated: boolean;
    cursor?: string;
  }>;
  get(key: string): Promise<PictureBody | null>;
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> },
  ): Promise<unknown>;
  delete(key: string): Promise<void>;
};

/** What a link change did. `cardIds` is the picture's list after the change, when there is one. */
export type PictureChange = {
  ok: boolean;
  message: string;
  pictureKey: string | null;
  cardIds: string[];
  /** Pictures that lost this card because the card can hold only one picture. */
  unlinkedKeys: string[];
};

/**
 * Every stored picture, and the settings. Keys that are not picture keys are ignored. A picture with
 * no card metadata is in the library with no card picked. Without a bucket there are simply no pictures.
 *
 * @param bucket - The R2 bucket, if bound.
 * @returns The pictures and settings.
 */
export async function loadPictures(
  bucket: PictureBucket | undefined,
): Promise<{ pictures: LinkedPicture[]; settings: PictureSettings }> {
  if (!bucket) {
    return { pictures: [], settings: { onlyOwn: [] } };
  }
  const pictures: LinkedPicture[] = [];
  let cursor: string | undefined;
  do {
    // List omits custom metadata unless asked. The card links live there.
    const page = await bucket.list({
      prefix: PICTURE_PREFIX,
      limit: 1000,
      include: ["customMetadata"],
      ...(cursor === undefined ? {} : { cursor }),
    });
    for (const object of page.objects) {
      const picture = parsePictureKey(object.key);
      if (picture) {
        pictures.push({ ...picture, cardIds: cardIdsFromMetadata(object.customMetadata) });
      }
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor !== undefined && pictures.length < MAX_LISTED_PICTURES);
  const settingsObject = await bucket.get(SETTINGS_KEY);
  return { pictures, settings: parsePictureSettings(settingsObject ? await settingsObject.text() : null) };
}

/**
 * Rewrites a picture with a new card list, keeping its bytes. An empty list clears the link metadata.
 * The file stays in the bucket either way.
 *
 * @param bucket - The R2 bucket.
 * @param key - The picture key.
 * @param cardIds - The cards the picture should be on.
 * @returns False when the key is not a picture, or the file is gone.
 */
export async function replacePictureLinks(bucket: PictureBucket, key: string, cardIds: readonly string[]): Promise<boolean> {
  if (parsePictureKey(key) === null) {
    return false;
  }
  const object = await bucket.get(key);
  if (!object) {
    return false;
  }
  const bytes = new Uint8Array(await object.arrayBuffer());
  await bucket.put(key, bytes, {
    httpMetadata: { contentType: pictureContentType(key) },
    customMetadata: metadataForCardIds(cardIds),
  });
  return true;
}

/**
 * Puts a picture on a card. The card's previous picture, if it had one, loses only that card. A third
 * card is refused and nothing is written: the picture keeps the cards it already has.
 *
 * @param bucket - The R2 bucket.
 * @param pictures - The pictures just loaded, including their links.
 * @param key - The picture to put on the card.
 * @param cardId - The card.
 * @param names - Names of cards, for the refusal message.
 * @returns What changed.
 */
export async function attachStoredPicture(
  bucket: PictureBucket,
  pictures: readonly LinkedPicture[],
  key: string,
  cardId: string,
  names: ReadonlyMap<string, string>,
): Promise<PictureChange> {
  const none: PictureChange = { ok: false, message: "That picture is not in the library.", pictureKey: null, cardIds: [], unlinkedKeys: [] };
  if (parsePictureKey(key) === null) {
    return none;
  }
  const picture = pictures.find((item) => item.key === key);
  if (!picture) {
    return none;
  }
  const plan = planPictureAttach(picture.cardIds, cardId, names);
  if (!plan.ok) {
    return { ok: false, message: plan.message, pictureKey: key, cardIds: [...picture.cardIds], unlinkedKeys: [] };
  }
  if (picture.cardIds.includes(cardId) && plan.cardIds.length === picture.cardIds.length) {
    return {
      ok: true,
      message: "That picture is already on this card.",
      pictureKey: key,
      cardIds: plan.cardIds,
      unlinkedKeys: [],
    };
  }
  const previous = pictures.filter((item) => item.key !== key && item.cardIds.includes(cardId));
  for (const other of previous) {
    const saved = await replacePictureLinks(bucket, other.key, planPictureUnlink(other.cardIds, cardId));
    if (!saved) {
      return { ok: false, message: "Could not replace the picture on this card.", pictureKey: key, cardIds: [...picture.cardIds], unlinkedKeys: [] };
    }
  }
  const saved = await replacePictureLinks(bucket, key, plan.cardIds);
  if (!saved) {
    for (const other of previous) {
      await replacePictureLinks(bucket, other.key, other.cardIds);
    }
    return { ok: false, message: "That picture is no longer in the library.", pictureKey: key, cardIds: [...picture.cardIds], unlinkedKeys: [] };
  }
  return {
    ok: true,
    message: previous.length > 0 ? "Replaced the picture on this card." : "Added the picture to this card.",
    pictureKey: key,
    cardIds: plan.cardIds,
    unlinkedKeys: previous.map((item) => item.key),
  };
}

/**
 * Takes a picture off one card. The file stays in the library, and any other card that has it keeps it.
 *
 * @param bucket - The R2 bucket.
 * @param pictures - The pictures just loaded.
 * @param cardId - The card.
 * @returns What changed.
 */
export async function unlinkStoredPicture(
  bucket: PictureBucket,
  pictures: readonly LinkedPicture[],
  cardId: string,
): Promise<PictureChange> {
  const picture = pictures.find((item) => item.cardIds.includes(cardId));
  if (!picture) {
    return { ok: true, message: "This card has no picture.", pictureKey: null, cardIds: [], unlinkedKeys: [] };
  }
  const cardIds = planPictureUnlink(picture.cardIds, cardId);
  const saved = await replacePictureLinks(bucket, picture.key, cardIds);
  if (!saved) {
    return {
      ok: false,
      message: "Could not remove the picture from this card.",
      pictureKey: picture.key,
      cardIds: [...picture.cardIds],
      unlinkedKeys: [],
    };
  }
  return {
    ok: true,
    message: "Removed the picture from this card. It is still in the library.",
    pictureKey: picture.key,
    cardIds,
    unlinkedKeys: [],
  };
}

/**
 * Deletes a picture from the bucket. The links go with the object, so every card loses it and nothing
 * else has to be cleaned up. A key that is not a picture is left alone.
 *
 * @param bucket - The R2 bucket.
 * @param key - The picture key.
 * @returns What changed.
 */
export async function removeStoredPicture(bucket: PictureBucket, key: string): Promise<PictureChange> {
  if (parsePictureKey(key) === null) {
    return { ok: false, message: "That picture is not in the library.", pictureKey: null, cardIds: [], unlinkedKeys: [] };
  }
  const object = await bucket.get(key);
  if (!object) {
    return { ok: false, message: "That picture is already gone.", pictureKey: key, cardIds: [], unlinkedKeys: [] };
  }
  await bucket.delete(key);
  return {
    ok: true,
    message: "Deleted the picture from the library and from every card.",
    pictureKey: key,
    cardIds: [],
    unlinkedKeys: [],
  };
}

/**
 * The response for `/media/<key>`: the picture, privately cached for a day. Anything that is not a
 * picture key, or not stored, is a plain 404, so the route can only ever serve pictures.
 *
 * @param bucket - The R2 bucket, if bound.
 * @param key - The key from the path.
 * @returns The response.
 */
export async function servePicture(bucket: PictureBucket | undefined, key: string): Promise<Response> {
  const notFound = new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });
  if (!bucket || parsePictureKey(key) === null) {
    return notFound;
  }
  const object = await bucket.get(key);
  if (!object) {
    return notFound;
  }
  return new Response(object.body, {
    headers: {
      "Content-Type": pictureContentType(key),
      "Content-Length": String(object.size),
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** One picture's links after a change: the key and the cards it is on now. */
export type PictureLinks = { key: string; cardIds: string[] };

/**
 * Moves picture links off cards that were replaced (an edited note) or drops them from cards that
 * were deleted. The files always stay in the library.
 *
 * @param bucket - The R2 bucket.
 * @param pictures - The pictures just loaded.
 * @param moves - Old card id to its replacement, or to null to drop the link. See {@link planCardMoves}.
 * @returns The pictures whose links changed, with their new card lists.
 */
export async function moveCardLinks(
  bucket: PictureBucket,
  pictures: readonly LinkedPicture[],
  moves: ReadonlyMap<string, string | null>,
): Promise<PictureLinks[]> {
  const changed: PictureLinks[] = [];
  for (const picture of pictures) {
    const cardIds = planCardMoves(picture.cardIds, moves);
    if (cardIds !== null && (await replacePictureLinks(bucket, picture.key, cardIds))) {
      changed.push({ key: picture.key, cardIds });
    }
  }
  return changed;
}

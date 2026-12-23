import { PICTURE_PREFIX, parsePictureKey, parsePictureSettings, pictureContentType } from "./pictures";
import type { Picture, PictureSettings } from "./pictures";

/** Where the per-category picture settings are kept, beside the pictures in the same bucket. */
export const SETTINGS_KEY = "settings/pictures.json";

/** The most pictures read per visit. Each list call returns up to 1,000. */
export const MAX_LISTED_PICTURES = 3000;

/** The part of an R2 bucket the picture store uses. `R2Bucket` satisfies it. */
export type PictureBucket = {
  list(options: { prefix: string; cursor?: string; limit?: number }): Promise<{
    objects: { key: string }[];
    truncated: boolean;
    cursor?: string;
  }>;
  get(key: string): Promise<{ body: ReadableStream; size: number; text(): Promise<string> } | null>;
  put(key: string, value: ArrayBuffer | Uint8Array | string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
};

/**
 * Every stored picture, and the settings. Keys that are not picture keys are ignored. Without a
 * bucket (not set up yet) there are simply no pictures.
 *
 * @param bucket - The R2 bucket, if bound.
 * @returns The pictures and settings.
 */
export async function loadPictures(bucket: PictureBucket | undefined): Promise<{ pictures: Picture[]; settings: PictureSettings }> {
  if (!bucket) {
    return { pictures: [], settings: { onlyOwn: [] } };
  }
  const pictures: Picture[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: PICTURE_PREFIX, limit: 1000, ...(cursor === undefined ? {} : { cursor }) });
    for (const object of page.objects) {
      const picture = parsePictureKey(object.key);
      if (picture) {
        pictures.push(picture);
      }
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor !== undefined && pictures.length < MAX_LISTED_PICTURES);
  const settingsObject = await bucket.get(SETTINGS_KEY);
  return { pictures, settings: parsePictureSettings(settingsObject ? await settingsObject.text() : null) };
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

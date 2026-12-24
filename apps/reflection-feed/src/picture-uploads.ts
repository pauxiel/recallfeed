import { iconForCategory } from "./category-icons";
import type { IconName } from "./category-icons";
import { pictureKey } from "./pictures";
import type { PICTURE_TYPES } from "./pictures";
import type { PictureBucket } from "./picture-store";

/** The most pictures one upload accepts. */
export const MAX_PICTURE_FILES = 5;

/**
 * The largest picture accepted, in bytes. The browser shrinks photos to about 1600 pixels before
 * sending them, which is usually a few hundred KB, and Next.js refuses a request over 1 MB.
 */
export const MAX_PICTURE_BYTES = 950 * 1024;

/** How many pictures one press of "Make AI pictures" creates. */
export const AI_PICTURES_PER_RUN = 3;

/** The Workers AI model used for pictures. */
export const AI_PICTURE_MODEL = "@cf/black-forest-labs/flux-1-schnell";

/** Where a picture is filed. This does not put it on a card. Null files it under the library path. */
export type PictureTarget = { category: string | null; heading: string | null };

/** What the picture forms show after a submission. `keys` are the pictures just saved, unattached. */
export type PictureFormState = { ok: boolean; message: string; keys: string[] } | null;

/**
 * The part of Workers AI the picture maker uses. The `AI` binding satisfies it. The model's input schema
 * allows only `prompt` and `steps` (`additionalProperties: false`), so nothing else may be sent: an
 * extra field such as `seed` makes every request fail. Each run gives a new picture anyway.
 */
export type PictureModel = {
  run(model: typeof AI_PICTURE_MODEL, input: { prompt: string; steps: number }): Promise<{ image?: string }>;
};

/**
 * The type of an image from its first bytes, not from its name or the browser's word for it.
 *
 * @param bytes - The file's contents.
 * @returns The extension, or null when it is not a JPEG, PNG or WebP image.
 */
export function detectPictureType(bytes: Uint8Array): keyof typeof PICTURE_TYPES | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpg";
  }
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)) {
    return "png";
  }
  const ascii = (from: number, to: number): string => String.fromCharCode(...bytes.slice(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") {
    return "webp";
  }
  return null;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/**
 * Saves uploaded pictures into the library. They are not linked to a card.
 *
 * @param bucket - The R2 bucket.
 * @param entries - The form's `pictures` entries. Text entries and empty inputs are ignored.
 * @param target - Where the file is filed. This does not put the picture on a card.
 * @param newId - Makes a random id (`crypto.randomUUID` in production).
 * @returns The message for the form, and the keys that were saved.
 */
export async function savePictures(
  bucket: PictureBucket,
  entries: readonly FormDataEntryValue[],
  target: PictureTarget,
  newId: () => string = () => crypto.randomUUID(),
): Promise<{ ok: boolean; message: string; saved: number; keys: string[] }> {
  const files = entries.filter((entry): entry is File => typeof entry !== "string" && entry.size > 0);
  if (files.length === 0) {
    return { ok: false, message: "Choose at least one picture.", saved: 0, keys: [] };
  }
  if (files.length > MAX_PICTURE_FILES) {
    return { ok: false, message: `Choose at most ${MAX_PICTURE_FILES} pictures at a time.`, saved: 0, keys: [] };
  }
  let saved = 0;
  const keys: string[] = [];
  const failures: string[] = [];
  for (const file of files) {
    if (file.size > MAX_PICTURE_BYTES) {
      failures.push(`${file.name} (too large)`);
      continue;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = detectPictureType(bytes);
    const key = type === null ? null : pictureKey(target, newId(), type);
    if (type === null) {
      failures.push(`${file.name} (not a JPEG, PNG or WebP picture)`);
      continue;
    }
    if (key === null) {
      return { ok: false, message: "That category or heading needs at least one letter or number.", saved, keys };
    }
    await bucket.put(key, bytes, { httpMetadata: { contentType: `image/${type === "jpg" ? "jpeg" : type}` } });
    keys.push(key);
    saved += 1;
  }
  const parts: string[] = [];
  if (saved > 0) {
    parts.push(`Added ${plural(saved, "picture")}.`);
  }
  if (failures.length > 0) {
    parts.push(`Not added: ${failures.join(", ")}.`);
  }
  return { ok: failures.length === 0, message: parts.join(" "), saved, keys };
}

// Calm scenes for each kind of category. Kept free of people and text so the pictures stay gentle,
// and they never use the note's own words, which can be personal or sensitive.
const SCENES: Record<IconName, readonly string[]> = {
  book: [
    "an open old book on a wooden desk beside a window with soft morning light",
    "a quiet library corner with warm lamplight and wooden shelves",
    "a reading nook with a cup of tea and an open book by a rainy window",
  ],
  cross: [
    "sunlight streaming through a simple chapel window onto wooden benches",
    "a simple wooden cross on a quiet green hill at sunrise",
    "a single candle glowing in a calm stone chapel",
  ],
  leaf: [
    "a sunrise over a winding path through green hills",
    "a small green sprout growing through dry ground in morning light",
    "a calm mountain lake at dawn with soft mist",
  ],
  coin: [
    "a tidy wooden desk with a notebook, a small plant and a glass jar of coins in daylight",
    "a small stack of coins beside a young plant in gentle light",
    "a calm city skyline at golden hour seen from a quiet balcony",
  ],
  heart: [
    "two cups of coffee on a wooden table by a sunny window",
    "a warm sunset over a quiet beach with two sets of footprints in the sand",
    "a cozy living room with soft evening lamplight",
  ],
  sun: [
    "a sunrise over a quiet field of tall grass",
    "a journal and pen on a windowsill at golden hour",
    "a peaceful garden path in morning light",
  ],
  bulb: [
    "a softly glowing light bulb on a tidy desk at dusk",
    "a calm workspace with paper sketches and a green plant",
    "a clear night sky full of stars over gentle hills",
  ],
  notebook: [
    "a calm lake at dawn with soft pastel colours",
    "a quiet forest path in soft morning light",
    "a cozy desk with an open notebook and a warm lamp",
  ],
};

const STYLE = "soft painterly illustration, calm and hopeful mood, gentle colours, no people, no text, no letters, no words";

/**
 * A prompt for a category picture: a calm scene that fits the kind of category, in one gentle style.
 *
 * @param category - The category's name.
 * @param index - Which of the category's scenes to use (wraps around).
 * @returns The prompt.
 */
export function aiPicturePrompt(category: string, index: number): string {
  const scenes = SCENES[iconForCategory(category)];
  return `${scenes[index % scenes.length] ?? scenes[0]}, ${STYLE}`;
}

/** Decodes Workers AI's base64 image text into bytes. */
function decodeBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Makes {@link AI_PICTURES_PER_RUN} pictures for a category with Workers AI and saves them in the
 * library, unattached (their ids start with "ai-"). A failed picture is skipped; the rest still save.
 * The request to the model is still only `prompt` and `steps`.
 *
 * @param model - Workers AI.
 * @param bucket - The R2 bucket.
 * @param category - The category's stored name, used only to choose a calm scene.
 * @param label - The category's display name, for the message.
 * @param newId - Makes a random id.
 * @param start - Which of the category's scenes to start from, so repeated runs vary.
 * @returns The message for the form, and the keys that were saved.
 */
export async function makeAiPictures(
  model: PictureModel,
  bucket: PictureBucket,
  category: string,
  label: string,
  newId: () => string = () => crypto.randomUUID(),
  start: () => number = () => Math.floor(Math.random() * 1_000_000),
): Promise<{ ok: boolean; message: string; saved: number; keys: string[] }> {
  let saved = 0;
  const keys: string[] = [];
  const first = start();
  for (let i = 0; i < AI_PICTURES_PER_RUN; i++) {
    try {
      const result = await model.run(AI_PICTURE_MODEL, { prompt: aiPicturePrompt(category, first + i), steps: 4 });
      const bytes = typeof result.image === "string" ? decodeBase64(result.image) : null;
      const type = bytes === null ? null : detectPictureType(bytes);
      const key = type === null ? null : pictureKey({ category, heading: null }, `ai-${newId()}`, type);
      if (bytes === null || type === null || key === null) {
        continue;
      }
      await bucket.put(key, bytes, { httpMetadata: { contentType: `image/${type === "jpg" ? "jpeg" : type}` } });
      keys.push(key);
      saved += 1;
    } catch (error) {
      // The model's message says why it refused (for example an invalid input). Prompts are fixed scenes,
      // never note text, so the message holds nothing personal.
      console.error({
        error: error instanceof Error ? error.name : "unknown",
        message: error instanceof Error ? error.message.slice(0, 300) : "",
        source: "reflection-feed",
        operation: "makeAiPictures",
      });
    }
  }
  if (saved === 0) {
    return { ok: false, message: "No pictures were made. Try again in a little while.", saved, keys };
  }
  return {
    ok: saved === AI_PICTURES_PER_RUN,
    message: `Made ${plural(saved, "picture")} for ${label}.`,
    saved,
    keys,
  };
}

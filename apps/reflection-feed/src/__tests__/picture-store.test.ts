import { describe, expect, it } from "vitest";
import { pictureForLinkedCard } from "../pictures";
import { SETTINGS_KEY, attachStoredPicture, loadPictures, removeStoredPicture, servePicture, unlinkStoredPicture } from "../picture-store";
import type { PictureBucket } from "../picture-store";

const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";

/** An in-memory bucket that pages its listing two objects at a time. */
function memoryBucket(objects: Record<string, string | Uint8Array>): PictureBucket & {
  lists: number;
  puts: string[];
  includes: string[][];
} {
  const bucket = {
    lists: 0,
    puts: [] as string[],
    includes: [] as string[][],
    async list(options: { prefix: string; cursor?: string; limit?: number; include?: ("httpMetadata" | "customMetadata")[] }) {
      bucket.includes.push(options.include ?? []);
      bucket.lists += 1;
      const keys = Object.keys(objects).filter((key) => key.startsWith(options.prefix)).sort();
      const start = options.cursor === undefined ? 0 : Number(options.cursor);
      const page = keys.slice(start, start + 2);
      const truncated = start + 2 < keys.length;
      return { objects: page.map((key) => ({ key })), truncated, ...(truncated ? { cursor: String(start + 2) } : {}) };
    },
    async get(key: string) {
      const value = objects[key];
      if (value === undefined) {
        return null;
      }
      const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
      return {
        body: new Response(bytes.slice()).body as ReadableStream,
        size: bytes.length,
        text: async () => new TextDecoder().decode(bytes),
        arrayBuffer: async () => bytes.slice().buffer,
      };
    },
    async put(key: string) {
      bucket.puts.push(key);
    },
    async delete() {
      return undefined;
    },
  };
  return bucket;
}

describe("loadPictures", () => {
  it("reads every page of pictures and ignores other keys", async () => {
    const bucket = memoryBucket({
      [`pictures/finance/_/${ID}.jpg`]: "a",
      [`pictures/growth/_/${ID}.png`]: "b",
      [`pictures/_any/_/${ID}.webp`]: "c",
      [`pictures/finance/_/not-a-good-key.gif`]: "d",
      "settings/pictures.json": '{"onlyOwn":["Easypeasy notes"]}',
    });
    const result = await loadPictures(bucket);
    expect(result.pictures.map((p) => p.category).sort()).toEqual(["_any", "finance", "growth"]);
    expect(result.pictures.every((picture) => picture.cardIds.length === 0)).toBe(true);
    expect(result.settings).toEqual({ onlyOwn: ["easypeasynotes"] });
    expect(bucket.lists).toBe(2);
    expect(bucket.includes.every((include) => include.includes("customMetadata"))).toBe(true);
  });

  it("has no pictures and no settings without a bucket", async () => {
    expect(await loadPictures(undefined)).toEqual({ pictures: [], settings: { onlyOwn: [] } });
  });

  it("works without a settings file", async () => {
    const result = await loadPictures(memoryBucket({ [`pictures/finance/_/${ID}.jpg`]: "a" }));
    expect(result.settings).toEqual({ onlyOwn: [] });
    expect(SETTINGS_KEY).toBe("settings/pictures.json");
  });
});

describe("servePicture", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const bucket = memoryBucket({ [`pictures/finance/_/${ID}.jpg`]: jpeg, "settings/pictures.json": "{}" });

  it("serves a stored picture privately with its type", async () => {
    const response = await servePicture(bucket, `pictures/finance/_/${ID}.jpg`);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/jpeg");
    expect(response.headers.get("Cache-Control")).toBe("private, max-age=86400");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(jpeg);
  });

  it("refuses anything that is not a stored picture", async () => {
    for (const key of ["settings/pictures.json", `pictures/finance/_/${"1".repeat(36)}.jpg`, "../x", ""]) {
      const response = await servePicture(bucket, key);
      expect(response.status).toBe(404);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    }
    expect((await servePicture(undefined, `pictures/finance/_/${ID}.jpg`)).status).toBe(404);
  });
});

const CARD_A = "11111111-1111-4111-8111-111111111111";
const CARD_B = "22222222-2222-4222-8222-222222222222";
const CARD_C = "33333333-3333-4333-8333-333333333333";
const KEY_A = `pictures/finance/_/${ID}.jpg`;
const KEY_B = "pictures/_any/_/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.png";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 4, 5, 6]);

type Stored = { bytes: Uint8Array; metadata: Record<string, string> };

/** A bucket that keeps bytes and card-link metadata, and records deletes. */
function linkBucket(initial: Record<string, Stored>): PictureBucket & { objects: Map<string, Stored>; deleted: string[] } {
  const objects = new Map(Object.entries(initial));
  const bucket = {
    objects,
    deleted: [] as string[],
    async list(options: { prefix: string }) {
      const keys = [...objects.keys()].filter((key) => key.startsWith(options.prefix)).sort();
      return {
        objects: keys.map((key) => ({ key, customMetadata: objects.get(key)?.metadata })),
        truncated: false,
      };
    },
    async get(key: string) {
      const value = objects.get(key);
      if (!value) {
        return null;
      }
      return {
        body: new Response(value.bytes.slice()).body as ReadableStream,
        size: value.bytes.length,
        customMetadata: value.metadata,
        text: async () => new TextDecoder().decode(value.bytes),
        arrayBuffer: async () => value.bytes.slice().buffer,
      };
    },
    async put(key: string, value: ArrayBuffer | Uint8Array | string, options?: { customMetadata?: Record<string, string> }) {
      const bytes = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value);
      objects.set(key, { bytes, metadata: { ...(options?.customMetadata ?? {}) } });
    },
    async delete(key: string) {
      bucket.deleted.push(key);
      objects.delete(key);
    },
  };
  return bucket;
}

describe("unlink versus storage delete", () => {
  it("unlinks a card and leaves the file, then deletes the file and every link", async () => {
    const bucket = linkBucket({
      [KEY_A]: { bytes: JPEG, metadata: { cards: `${CARD_A},${CARD_B}` } },
      [KEY_B]: { bytes: JPEG, metadata: {} },
      "settings/pictures.json": { bytes: new TextEncoder().encode("{}"), metadata: {} },
    });
    const before = await loadPictures(bucket);
    expect(pictureForLinkedCard(CARD_A, before.pictures)).toBe(KEY_A);
    expect(before.pictures.find((picture) => picture.key === KEY_A)?.cardIds).toEqual([CARD_A, CARD_B]);

    const unlinked = await unlinkStoredPicture(bucket, before.pictures, CARD_A);
    expect(unlinked).toMatchObject({ ok: true, pictureKey: KEY_A, cardIds: [CARD_B] });
    expect(bucket.deleted).toEqual([]);
    expect(bucket.objects.has(KEY_A)).toBe(true);
    expect(bucket.objects.get(KEY_A)?.bytes).toEqual(JPEG);

    const afterUnlink = await loadPictures(bucket);
    expect(pictureForLinkedCard(CARD_A, afterUnlink.pictures)).toBeNull();
    expect(pictureForLinkedCard(CARD_B, afterUnlink.pictures)).toBe(KEY_A);
    expect(bucket.objects.has("settings/pictures.json")).toBe(true);

    const deleted = await removeStoredPicture(bucket, KEY_A);
    expect(deleted.ok).toBe(true);
    expect(bucket.deleted).toEqual([KEY_A]);
    expect(bucket.objects.has(KEY_A)).toBe(false);
    expect(bucket.objects.has(KEY_B)).toBe(true);
    expect(bucket.objects.has("settings/pictures.json")).toBe(true);
    const afterDelete = await loadPictures(bucket);
    expect(pictureForLinkedCard(CARD_A, afterDelete.pictures)).toBeNull();
    expect(pictureForLinkedCard(CARD_B, afterDelete.pictures)).toBeNull();
    expect(afterDelete.pictures.map((picture) => picture.key)).toEqual([KEY_B]);
  });

  it("refuses a third card without dropping an older one, and replaces the one picture on a card", async () => {
    const bucket = linkBucket({
      [KEY_A]: { bytes: JPEG, metadata: { cards: CARD_A } },
      [KEY_B]: { bytes: JPEG, metadata: { cards: `${CARD_B},${CARD_C}` } },
    });
    const pictures = (await loadPictures(bucket)).pictures;
    const names = new Map([
      [CARD_A, "Quiet verse (Bible study)"],
      [CARD_B, "Budget (Finance)"],
      [CARD_C, "The 7 baby steps (Finance)"],
    ]);

    const refused = await attachStoredPicture(bucket, pictures, KEY_B, CARD_A, names);
    expect(refused.ok).toBe(false);
    expect(refused.message).toContain("Budget (Finance)");
    expect(refused.message).toContain("The 7 baby steps (Finance)");
    expect(refused.cardIds).toEqual([CARD_B, CARD_C]);
    const still = await loadPictures(bucket);
    expect(pictureForLinkedCard(CARD_A, still.pictures)).toBe(KEY_A);
    expect(still.pictures.find((picture) => picture.key === KEY_B)?.cardIds).toEqual([CARD_B, CARD_C]);

    const replaced = await attachStoredPicture(bucket, still.pictures, KEY_B, CARD_A, names);
    expect(replaced.ok).toBe(false);

    const open = linkBucket({
      [KEY_A]: { bytes: JPEG, metadata: { cards: CARD_A } },
      [KEY_B]: { bytes: JPEG, metadata: {} },
    });
    const openPictures = (await loadPictures(open)).pictures;
    const swapped = await attachStoredPicture(open, openPictures, KEY_B, CARD_A, names);
    expect(swapped).toMatchObject({ ok: true, pictureKey: KEY_B, cardIds: [CARD_A], unlinkedKeys: [KEY_A] });
    const after = await loadPictures(open);
    expect(pictureForLinkedCard(CARD_A, after.pictures)).toBe(KEY_B);
    expect(after.pictures.find((picture) => picture.key === KEY_A)?.cardIds).toEqual([]);
    expect(open.objects.has(KEY_A)).toBe(true);
    expect(open.deleted).toEqual([]);
  });
});

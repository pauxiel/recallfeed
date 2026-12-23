import { describe, expect, it } from "vitest";
import { SETTINGS_KEY, loadPictures, servePicture } from "../picture-store";
import type { PictureBucket } from "../picture-store";

const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";

/** An in-memory bucket that pages its listing two objects at a time. */
function memoryBucket(objects: Record<string, string | Uint8Array>): PictureBucket & { lists: number; puts: string[] } {
  const bucket = {
    lists: 0,
    puts: [] as string[],
    async list(options: { prefix: string; cursor?: string; limit?: number }) {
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
      };
    },
    async put(key: string) {
      bucket.puts.push(key);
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
    expect(result.settings).toEqual({ onlyOwn: ["easypeasynotes"] });
    expect(bucket.lists).toBe(2);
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

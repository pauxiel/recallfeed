import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AI_PICTURES_PER_RUN,
  AI_PICTURE_MODEL,
  MAX_PICTURE_BYTES,
  MAX_PICTURE_FILES,
  aiPicturePrompt,
  detectPictureType,
  makeAiPictures,
  savePictures,
} from "../picture-uploads";
import type { PictureModel } from "../picture-uploads";
import type { PictureBucket } from "../picture-store";
import { parsePictureKey } from "../pictures";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const WEBP = new TextEncoder().encode("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ");

function bucket(): PictureBucket & { saved: { key: string; type: string | undefined; size: number; cards: string | undefined }[] } {
  const saved: { key: string; type: string | undefined; size: number; cards: string | undefined }[] = [];
  return {
    saved,
    async list() {
      return { objects: [], truncated: false };
    },
    async get() {
      return null;
    },
    async put(key, value, options) {
      saved.push({
        key,
        type: options?.httpMetadata?.contentType,
        size: (value as Uint8Array).length,
        cards: options?.customMetadata?.cards,
      });
    },
    async delete() {
      return undefined;
    },
  };
}

let counter = 0;
const nextId = (): string => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("detectPictureType", () => {
  it("knows JPEG, PNG and WebP by their first bytes", () => {
    expect(detectPictureType(JPEG)).toBe("jpg");
    expect(detectPictureType(PNG)).toBe("png");
    expect(detectPictureType(WEBP)).toBe("webp");
  });

  it("rejects anything else, whatever its name says", () => {
    expect(detectPictureType(new TextEncoder().encode("<svg xmlns=...>"))).toBeNull();
    expect(detectPictureType(new TextEncoder().encode("GIF89a......"))).toBeNull();
    expect(detectPictureType(new Uint8Array([0xff, 0xd8]))).toBeNull();
    expect(detectPictureType(new Uint8Array())).toBeNull();
  });
});

describe("savePictures", () => {
  it("saves each picture for its category and heading, with its real type", async () => {
    const store = bucket();
    const files = [new File([JPEG], "a.jpg"), new File([PNG], "b.png")];
    const result = await savePictures(store, files, { category: "Bible study", heading: "word for new season" }, nextId);

    expect(result).toMatchObject({ ok: true, message: "Added 2 pictures.", saved: 2 });
    expect(result.keys).toHaveLength(2);
    expect(store.saved.every((item) => item.cards === undefined)).toBe(true);
    expect(store.saved.map((s) => [parsePictureKey(s.key)?.category, parsePictureKey(s.key)?.heading, s.type])).toEqual([
      ["biblestudy", "wordfornewseason", "image/jpeg"],
      ["biblestudy", "wordfornewseason", "image/png"],
    ]);
  });

  it("saves any-card pictures", async () => {
    const store = bucket();
    await savePictures(store, [new File([WEBP], "c.webp")], { category: null, heading: null }, nextId);
    expect(parsePictureKey(store.saved[0]?.key ?? "")).toMatchObject({ category: "_any", heading: "_" });
  });

  it("skips files that are not pictures or too large, and names them", async () => {
    const store = bucket();
    const big = new File([new Uint8Array(MAX_PICTURE_BYTES + 1)], "huge.jpg");
    const svg = new File(["<svg/>"], "drawing.jpg");
    const result = await savePictures(store, [big, svg, new File([JPEG], "ok.jpg")], { category: "Finance", heading: null }, nextId);
    expect(result).toMatchObject({
      ok: false,
      message: "Added 1 picture. Not added: huge.jpg (too large), drawing.jpg (not a JPEG, PNG or WebP picture).",
      saved: 1,
    });
    expect(result.keys).toHaveLength(1);
    expect(store.saved).toHaveLength(1);
  });

  it("asks for a picture, and refuses too many, without saving", async () => {
    const store = bucket();
    expect(await savePictures(store, ["text", new File([], "")], { category: "Finance", heading: null })).toEqual({
      ok: false,
      message: "Choose at least one picture.",
      saved: 0,
      keys: [],
    });
    const many = Array.from({ length: MAX_PICTURE_FILES + 1 }, (_, i) => new File([JPEG], `${i}.jpg`));
    expect((await savePictures(store, many, { category: "Finance", heading: null })).message).toBe(
      `Choose at most ${MAX_PICTURE_FILES} pictures at a time.`,
    );
    expect(store.saved).toHaveLength(0);
  });

  it("refuses a category with no letters or digits", async () => {
    const store = bucket();
    const result = await savePictures(store, [new File([JPEG], "a.jpg")], { category: "!!!", heading: null }, nextId);
    expect(result.ok).toBe(false);
    expect(store.saved).toHaveLength(0);
  });
});

describe("aiPicturePrompt", () => {
  it("describes a calm scene that suits the category, with no people or words", () => {
    const prompt = aiPicturePrompt("Bible study", 0);
    expect(prompt).toContain("book");
    expect(prompt).toContain("no people");
    expect(prompt).toContain("no text");
    expect(aiPicturePrompt("Finance", 0)).toContain("coins");
  });

  it("never uses the category's own words, and varies by index", () => {
    expect(aiPicturePrompt("Easypeasy notes", 0).toLowerCase()).not.toContain("easypeasy");
    expect(new Set([0, 1, 2].map((i) => aiPicturePrompt("Growth", i))).size).toBe(3);
    expect(aiPicturePrompt("Growth", 3)).toBe(aiPicturePrompt("Growth", 0));
  });
});

describe("makeAiPictures", () => {
  const jpegBase64 = btoa(String.fromCharCode(...JPEG));

  it("makes and saves the pictures as the category's own AI pictures", async () => {
    const store = bucket();
    const prompts: string[] = [];
    const model: PictureModel = {
      async run(name, input) {
        expect(name).toBe(AI_PICTURE_MODEL);
        // The model's schema allows exactly these fields; anything more makes every request fail.
        expect(Object.keys(input).sort()).toEqual(["prompt", "steps"]);
        expect(input.steps).toBe(4);
        prompts.push(input.prompt);
        return { image: jpegBase64 };
      },
    };
    const result = await makeAiPictures(model, store, "bible-study", "Bible study", nextId, () => 0);
    expect(result).toMatchObject({ ok: true, message: `Made ${AI_PICTURES_PER_RUN} pictures for Bible study.`, saved: AI_PICTURES_PER_RUN });
    expect(result.keys).toHaveLength(AI_PICTURES_PER_RUN);
    expect(store.saved.every((item) => item.cards === undefined)).toBe(true);
    expect(prompts).toHaveLength(AI_PICTURES_PER_RUN);
    expect(new Set(prompts).size).toBe(AI_PICTURES_PER_RUN);
    for (const saved of store.saved) {
      expect(parsePictureKey(saved.key)).toMatchObject({ category: "biblestudy", heading: "_", isAi: true });
      expect(saved.type).toBe("image/jpeg");
      expect(saved.size).toBe(JPEG.length);
    }
  });

  it("keeps the pictures that worked when some fail", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const store = bucket();
    let call = 0;
    const model: PictureModel = {
      async run() {
        call += 1;
        if (call === 2) {
          throw new Error("capacity");
        }
        return call === 3 ? { image: btoa("not an image") } : { image: jpegBase64 };
      },
    };
    const result = await makeAiPictures(model, store, "Finance", "Finance", nextId, () => 0);
    expect(result).toMatchObject({ ok: false, message: "Made 1 picture for Finance.", saved: 1 });
    expect(result.keys).toHaveLength(1);
  });

  it("says so when nothing could be made", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const model: PictureModel = {
      async run() {
        throw new Error("down");
      },
    };
    expect(await makeAiPictures(model, bucket(), "Finance", "Finance", nextId, () => 0)).toEqual({
      ok: false,
      message: "No pictures were made. Try again in a little while.",
      saved: 0,
      keys: [],
    });
  });
});

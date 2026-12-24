import { describe, expect, it } from "vitest";
import { HISTORY_KEY, MAX_HISTORY_ENTRIES, addedEntries, appendHistory, loadHistory, parseHistory } from "../note-history";
import type { HistoryBucket, HistoryEntry } from "../note-history";
import { parsePictureKey } from "../pictures";

function memoryBucket(initial?: string): HistoryBucket & { stored: () => string | undefined; puts: number } {
  let value = initial;
  const bucket = {
    puts: 0,
    stored: () => value,
    async get(key: string) {
      expect(key).toBe(HISTORY_KEY);
      return value === undefined ? null : { text: async () => value as string };
    },
    async put(key: string, text: string) {
      expect(key).toBe(HISTORY_KEY);
      bucket.puts += 1;
      value = text;
    },
  };
  return bucket;
}

const entry = (category: string, at = "2026-12-24T10:00:00.000Z"): HistoryEntry => ({ at, action: "added", file: `${category}.md`, category, cards: 3 });

describe("parseHistory", () => {
  it("reads good entries and skips broken ones or a broken file", () => {
    const good = entry("finance");
    const text = JSON.stringify([good, { at: "nope", action: "added", file: null, category: "x", cards: 1 }, { ...good, cards: -1 }, { ...good, action: "edited" }, null]);
    expect(parseHistory(text)).toEqual([good]);
    expect(parseHistory("{not json")).toEqual([]);
    expect(parseHistory('{"a":1}')).toEqual([]);
    expect(parseHistory(null)).toEqual([]);
  });
});

describe("appendHistory and loadHistory", () => {
  it("puts the newest first and keeps only the newest entries", async () => {
    const bucket = memoryBucket();
    await appendHistory(bucket, [entry("first"), entry("second")]);
    await appendHistory(bucket, [entry("third")]);
    expect((await loadHistory(bucket)).map((item) => item.category)).toEqual(["third", "second", "first"]);

    const many = Array.from({ length: MAX_HISTORY_ENTRIES + 5 }, (_, i) => entry(`c${i}`));
    const after = await appendHistory(bucket, many);
    expect(after).toHaveLength(MAX_HISTORY_ENTRIES);
    expect(after[0]?.category).toBe(`c${MAX_HISTORY_ENTRIES + 4}`);
  });

  it("writes nothing for no entries, and has no history without a bucket", async () => {
    const bucket = memoryBucket();
    await appendHistory(bucket, []);
    expect(bucket.puts).toBe(0);
    expect(await loadHistory(undefined)).toEqual([]);
  });

  it("stores only names, counts and times, never note text", () => {
    const [made] = addedEntries([{ file: null, category: "Finance", cards: 2 }], new Date("2026-12-24T12:00:00Z"));
    expect(made).toEqual({ at: "2026-12-24T12:00:00.000Z", action: "added", file: null, category: "Finance", cards: 2 });
  });

  it("is never a picture key, so /media/ cannot serve it", () => {
    expect(parsePictureKey(HISTORY_KEY)).toBeNull();
  });
});

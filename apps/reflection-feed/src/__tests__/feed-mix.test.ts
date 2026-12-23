import type { FeedItem, Note, Source } from "@recallfeed/core";
import { describe, expect, it } from "vitest";
import {
  BATCH_SIZE,
  attachPictures,
  MAX_FEED_PAGES,
  buildFeedBatch,
  displaySourceName,
  newSeed,
  seededRandom,
  shuffled,
} from "../feed-mix";
import type { FeedSources } from "../feed-mix";

function card(id: string, sourceId: string, noteId = `n-${id}`, reviewCount = 0): FeedItem {
  return {
    id,
    noteId,
    sourceId,
    cardType: "original",
    content: `content ${id}`,
    isAiGenerated: false,
    isPublished: false,
    reviewCount,
    lastReviewedAt: null,
    savedAt: null,
    snoozedUntil: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  } as FeedItem;
}

type Fake = FeedSources & { requests: (string | undefined)[]; sourceLookups: string[]; noteLookups: string[] };

/** A feed over the given cards in pages of 50, with sources named in `names` and every note titled. */
function fakeSources(cards: FeedItem[], names: Record<string, string>): Fake {
  const fake: Fake = {
    requests: [],
    sourceLookups: [],
    noteLookups: [],
    async listFeedItems(options) {
      fake.requests.push(options.cursor);
      expect(options.isPublicRequest).toBe(false);
      const start = options.cursor === undefined ? 0 : Number(options.cursor);
      const next = start + options.limit;
      return { items: cards.slice(start, next), nextCursor: next < cards.length ? String(next) : null };
    },
    async getSource(id) {
      fake.sourceLookups.push(id);
      return names[id] === undefined ? null : ({ id, name: names[id] } as Source);
    },
    async getNotes(sourceId) {
      fake.noteLookups.push(sourceId);
      return cards
        .filter((c) => c.sourceId === sourceId)
        .map((c) => ({ id: c.noteId, sourceId, title: `Title of ${c.id}` }) as Note);
    },
  };
  return fake;
}

const NAMES = { s1: "easypeasy-notes", s2: "bible-study", s3: "Finance" };
const MIXED = [
  ...Array.from({ length: 30 }, (_, i) => card(`a${i}`, "s1")),
  ...Array.from({ length: 10 }, (_, i) => card(`b${i}`, "s2")),
  ...Array.from({ length: 5 }, (_, i) => card(`c${i}`, "s3")),
];

describe("seededRandom and shuffled", () => {
  it("gives the same order for the same seed and a different one for another seed", () => {
    const items = Array.from({ length: 40 }, (_, i) => i);
    expect(shuffled(items, seededRandom(7))).toEqual(shuffled(items, seededRandom(7)));
    expect(shuffled(items, seededRandom(7))).not.toEqual(shuffled(items, seededRandom(8)));
  });

  it("returns every item once and leaves the input alone", () => {
    const input = ["a", "b", "c", "d", "e"];
    const result = shuffled(input, seededRandom(42));
    expect([...result].sort()).toEqual(input);
    expect(input).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("stays in [0, 1)", () => {
    const random = seededRandom(123);
    for (let i = 0; i < 500; i++) {
      const value = random();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("can produce every order of three items", () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 200; seed++) {
      seen.add(shuffled([1, 2, 3], seededRandom(seed)).join(""));
    }
    expect(seen.size).toBe(6);
  });

  it("makes 32-bit seeds", () => {
    for (let i = 0; i < 50; i++) {
      const seed = newSeed();
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThan(2 ** 32);
    }
  });
});

describe("displaySourceName", () => {
  it("turns a file name into a readable label", () => {
    expect(displaySourceName("easypeasy-notes")).toBe("Easypeasy notes");
    expect(displaySourceName("bible_study")).toBe("Bible study");
    expect(displaySourceName("  sermon--notes ")).toBe("Sermon notes");
  });

  it("falls back to Notes for an empty name", () => {
    expect(displaySourceName("")).toBe("Notes");
    expect(displaySourceName("--")).toBe("Notes");
  });
});

describe("buildFeedBatch", () => {
  it("shows the first batch of all cards with their category and heading", async () => {
    const sources = fakeSources(MIXED, NAMES);
    const batch = await buildFeedBatch(sources, { category: null, seed: 1, offset: 0 });

    expect(batch.total).toBe(45);
    expect(batch.cards).toHaveLength(16);
    const first = batch.cards[0];
    expect(first?.noteTitle).toBe(`Title of ${first?.id}`);
    expect(["Easypeasy notes", "Bible study", "Finance"]).toContain(first?.sourceName);
    expect(Object.keys(first ?? {}).sort()).toEqual(["cardType", "content", "id", "noteTitle", "pictureUrl", "reviewCount", "sourceName"]);
    expect(first?.pictureUrl).toBeNull();
  });

  it("lists every category with its card count, sorted by name", async () => {
    const batch = await buildFeedBatch(fakeSources(MIXED, NAMES), { category: null, seed: 1, offset: 0 });
    expect(batch.categories).toEqual([
      { name: "bible-study", label: "Bible study", count: 10 },
      { name: "easypeasy-notes", label: "Easypeasy notes", count: 30 },
      { name: "Finance", label: "Finance", count: 5 },
    ]);
  });

  it("shows only the chosen category", async () => {
    const batch = await buildFeedBatch(fakeSources(MIXED, NAMES), { category: "bible-study", seed: 3, offset: 0 });
    expect(batch.total).toBe(10);
    expect(batch.cards).toHaveLength(10);
    expect(new Set(batch.cards.map((c) => c.sourceName))).toEqual(new Set(["Bible study"]));
    expect(batch.categories).toHaveLength(3);
  });

  it("continues the same order across batches, with no repeats and nothing missed", async () => {
    const sources = fakeSources(MIXED, NAMES);
    const seen: string[] = [];
    for (let offset = 0; offset < 45; offset += BATCH_SIZE) {
      const batch = await buildFeedBatch(sources, { category: null, seed: 99, offset });
      seen.push(...batch.cards.map((c) => c.id));
    }
    expect(seen).toHaveLength(45);
    expect(new Set(seen).size).toBe(45);
    const after = await buildFeedBatch(sources, { category: null, seed: 99, offset: 48 });
    expect(after.cards).toEqual([]);
  });

  it("mixes categories rather than grouping them", async () => {
    const batch = await buildFeedBatch(fakeSources(MIXED, NAMES), { category: null, seed: 5, offset: 0 });
    const ids = batch.cards.map((c) => c.id);
    expect(ids).not.toEqual(MIXED.slice(0, BATCH_SIZE).map((c) => c.id));
  });

  it("reads all pages up to the limit and no further", async () => {
    const many = Array.from({ length: 2000 }, (_, i) => card(`m${i}`, "s1"));
    const sources = fakeSources(many, NAMES);
    const batch = await buildFeedBatch(sources, { category: null, seed: 1, offset: 0 });
    expect(sources.requests).toHaveLength(MAX_FEED_PAGES);
    expect(sources.requests[1]).toBe("50");
    expect(batch.total).toBe(MAX_FEED_PAGES * 50);
  });

  it("looks up each source once, and notes only for the sources in the batch", async () => {
    const sources = fakeSources(MIXED, NAMES);
    await buildFeedBatch(sources, { category: "Finance", seed: 2, offset: 0 });
    expect(sources.sourceLookups.sort()).toEqual(["s1", "s2", "s3"]);
    expect(sources.noteLookups).toEqual(["s3"]);
  });

  it("keeps a card whose source is gone, under Notes", async () => {
    const batch = await buildFeedBatch(fakeSources([card("x", "gone")], {}), { category: null, seed: 1, offset: 0 });
    expect(batch.cards[0]).toMatchObject({ id: "x", sourceName: "Notes" });
  });

  it("returns an empty batch for an empty feed after one request", async () => {
    const sources = fakeSources([], NAMES);
    expect(await buildFeedBatch(sources, { category: null, seed: 1, offset: 0 })).toEqual({ cards: [], total: 0, categories: [] });
    expect(sources.requests).toHaveLength(1);
  });

  it("passes on each card's review count", async () => {
    const batch = await buildFeedBatch(fakeSources([card("r", "s1", "n-r", 4)], NAMES), { category: null, seed: 1, offset: 0 });
    expect(batch.cards[0]?.reviewCount).toBe(4);
  });
});

describe("attachPictures", () => {
  it("sets each card's picture path from the picture rules", () => {
    const heading = "Chapter 5: Brainwashing";
    const key = "pictures/easypeasynotes/chapter5brainwashing/0f8fad5b-d9cb-469f-a165-70867728950e.jpg";
    const cards = [
      { id: "c1", cardType: "original" as const, content: "x", reviewCount: 0, sourceName: "Easypeasy notes", noteTitle: heading, pictureUrl: null },
      { id: "c2", cardType: "original" as const, content: "y", reviewCount: 0, sourceName: "Finance", noteTitle: null, pictureUrl: null },
    ];
    const result = attachPictures(cards, [{ key, category: "easypeasynotes", heading: "chapter5brainwashing", isAi: false }], { onlyOwn: [] });
    expect(result[0]?.pictureUrl).toBe(`/media/${key}`);
    expect(result[1]?.pictureUrl).toBeNull();
    expect(cards[0]?.pictureUrl).toBeNull();
  });
});

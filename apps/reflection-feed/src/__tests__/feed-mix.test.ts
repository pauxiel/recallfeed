import type { FeedItem, Note, Source } from "@recallfeed/core";
import { describe, expect, it } from "vitest";
import { MAX_MIX_PAGES, MIX_SIZE, cryptoRandom, displaySourceName, labelCards, pickMix, shuffled } from "../feed-mix";
import type { FeedReader } from "../feed-mix";

function card(id: string, sourceId = "s1", noteId = `n-${id}`): FeedItem {
  return {
    id,
    noteId,
    sourceId,
    cardType: "original",
    content: `content ${id}`,
    isAiGenerated: false,
    isPublished: false,
    reviewCount: 0,
    lastReviewedAt: null,
    savedAt: null,
    snoozedUntil: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  } as FeedItem;
}

/** A reader over `total` cards in pages of 50, recording each request. */
function reader(total: number): FeedReader & { requests: { cursor?: string; limit: number }[] } {
  const all = Array.from({ length: total }, (_, i) => card(String(i)));
  const requests: { cursor?: string; limit: number }[] = [];
  return {
    requests,
    async listFeedItems(options) {
      requests.push({ limit: options.limit, ...(options.cursor === undefined ? {} : { cursor: options.cursor }) });
      expect(options.isPublicRequest).toBe(false);
      const start = options.cursor === undefined ? 0 : Number(options.cursor);
      const items = all.slice(start, start + options.limit);
      const next = start + options.limit;
      return { items, nextCursor: next < total ? String(next) : null };
    },
  };
}

/** A fixed sequence of "random" numbers, repeating. */
function sequence(...values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length] ?? 0;
}

describe("shuffled", () => {
  it("returns every item once and leaves the input alone", () => {
    const input = ["a", "b", "c", "d", "e"];
    const result = shuffled(input, sequence(0.9, 0.1, 0.5, 0.3));
    expect([...result].sort()).toEqual(input);
    expect(input).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("actually reorders when the random source says so", () => {
    expect(shuffled([1, 2, 3], sequence(0))).toEqual([2, 3, 1]);
    expect(shuffled([1, 2, 3], sequence(0.999))).toEqual([1, 2, 3]);
  });

  it("can produce every order of three items", () => {
    const seen = new Set<string>();
    for (let a = 0; a < 3; a++) {
      for (let b = 0; b < 2; b++) {
        seen.add(shuffled([1, 2, 3], sequence((a + 0.5) / 3, (b + 0.5) / 2)).join(""));
      }
    }
    expect(seen.size).toBe(6);
  });
});

describe("cryptoRandom", () => {
  it("stays in [0, 1)", () => {
    for (let i = 0; i < 200; i++) {
      const value = cryptoRandom();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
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

describe("pickMix", () => {
  it("keeps at most MIX_SIZE cards, shuffled from every page", async () => {
    const r = reader(120);
    const random = sequence(0.73, 0.11, 0.42, 0.95, 0.27);
    const mix = await pickMix(r, random);
    expect(mix).toHaveLength(MIX_SIZE);
    expect(r.requests.map((q) => q.cursor)).toEqual([undefined, "50", "100"]);
    expect(r.requests.every((q) => q.limit === 50)).toBe(true);

    const all = Array.from({ length: 120 }, (_, i) => String(i));
    const expected = shuffled(all, sequence(0.73, 0.11, 0.42, 0.95, 0.27)).slice(0, MIX_SIZE);
    expect(mix.map((c) => c.id)).toEqual(expected);
    expect(expected.some((id) => Number(id) >= 100)).toBe(true);
  });

  it("returns all cards when there are fewer than MIX_SIZE", async () => {
    const mix = await pickMix(reader(5), sequence(0.5));
    expect(mix.map((c) => c.id).sort()).toEqual(["0", "1", "2", "3", "4"]);
  });

  it("stops after MAX_MIX_PAGES pages", async () => {
    const r = reader(1000);
    await pickMix(r, sequence(0.5));
    expect(r.requests).toHaveLength(MAX_MIX_PAGES);
  });

  it("returns nothing for an empty feed, after one request", async () => {
    const r = reader(0);
    expect(await pickMix(r)).toEqual([]);
    expect(r.requests).toHaveLength(1);
  });
});

describe("labelCards", () => {
  const sources: Record<string, Source> = {
    s1: { id: "s1", name: "easypeasy-notes" } as Source,
    s2: { id: "s2", name: "bible-study" } as Source,
  };
  const notes: Record<string, Note[]> = {
    s1: [{ id: "n1", sourceId: "s1", title: "Chapter 5: Brainwashing" } as Note],
    s2: [{ id: "n2", sourceId: "s2", title: null } as Note],
  };

  it("adds each card's file name and heading, looking each source up once", async () => {
    const calls: string[] = [];
    const lookups = {
      getSource: async (id: string) => {
        calls.push(`source ${id}`);
        return sources[id] ?? null;
      },
      getNotes: async (id: string) => {
        calls.push(`notes ${id}`);
        return notes[id] ?? [];
      },
    };
    const labelled = await labelCards([card("a", "s1", "n1"), card("b", "s2", "n2"), card("c", "s1", "n1")], lookups);

    expect(labelled.map((c) => [c.id, c.sourceName, c.noteTitle])).toEqual([
      ["a", "Easypeasy notes", "Chapter 5: Brainwashing"],
      ["b", "Bible study", null],
      ["c", "Easypeasy notes", "Chapter 5: Brainwashing"],
    ]);
    expect(calls.sort()).toEqual(["notes s1", "notes s2", "source s1", "source s2"]);
  });

  it("still shows a card whose source or note is gone", async () => {
    const labelled = await labelCards([card("x", "gone", "missing")], {
      getSource: async () => null,
      getNotes: async () => [],
    });
    expect(labelled[0]).toMatchObject({ id: "x", sourceName: "Notes", noteTitle: null });
  });
});

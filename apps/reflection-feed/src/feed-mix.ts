import type { CardType, FeedItem, Note, Source } from "@recallfeed/core";
import { pictureForLinkedCard } from "./pictures";
import type { SearchableNote } from "./search";
import { searchOpenTab } from "./search";

/** How many cards appear at once: the first screen, and each batch loaded while scrolling. */
export const BATCH_SIZE = 16;

/**
 * How many pages of 50 cards a visit reads. Each page is one database request, and a free-plan Worker
 * may make 50 requests per visit, so this leaves room for the source and note lookups.
 */
export const MAX_FEED_PAGES = 10;

/** What the page needs to show one card. Plain data, so it can be sent to the browser. */
export type CardView = {
  id: string;
  /** The note the card came from. A note can have several cards (an original and a highlight). */
  noteId: string;
  cardType: CardType;
  content: string;
  reviewCount: number;
  /** The category's display name, for example "Bible study". */
  sourceName: string;
  /** The heading the note sat under, if any. */
  noteTitle: string | null;
  /** The picture to show above the text, as a path on this site, or null. */
  pictureUrl: string | null;
};

/** One category tag: the stored source name, its display name and how many cards it has. */
export type Category = { name: string; label: string; count: number };

/** One screen's worth of the feed. */
export type FeedBatch = {
  cards: CardView[];
  /** How many cards the current filter has in total, to know when everything has been shown. */
  total: number;
  /** Every category with visible cards, for the tags and the upload dropdown. */
  categories: Category[];
};

/** What building a batch needs. Production passes the feed engine and the database queries. */
export type FeedSources = {
  listFeedItems(options: { isPublicRequest: boolean; limit: number; cursor?: string }): Promise<{
    items: FeedItem[];
    nextCursor: string | null;
  }>;
  getSource(id: string): Promise<Source | null>;
  getNotes(sourceId: string): Promise<Note[]>;
};

/** A number in [0, 1). */
export type RandomSource = () => number;

/** A fresh random seed for one visit's order, from the Web Crypto API. */
export function newSeed(): number {
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  return buffer[0] ?? 0;
}

/**
 * A repeatable random sequence (mulberry32). The same seed always gives the same order, so the batches
 * loaded while scrolling continue the first screen's order without repeats.
 *
 * @param seed - A 32-bit unsigned integer.
 * @returns The random source.
 */
export function seededRandom(seed: number): RandomSource {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/**
 * A copy of `items` in random order (Fisher-Yates). Every order is equally likely.
 *
 * @param items - The items to shuffle. Not modified.
 * @param random - The random source.
 * @returns The shuffled copy.
 */
export function shuffled<T>(items: readonly T[], random: RandomSource): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const a = copy[i] as T;
    copy[i] = copy[j] as T;
    copy[j] = a;
  }
  return copy;
}

/**
 * A source's name as shown on cards and tags: the file name or category, made readable.
 * `easypeasy-notes` becomes "Easypeasy notes" and `bible_study` becomes "Bible study".
 *
 * @param name - The stored source name.
 * @returns The display name.
 */
export function displaySourceName(name: string): string {
  const words = name.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return words === "" ? "Notes" : words.charAt(0).toUpperCase() + words.slice(1);
}

async function collectVisibleCards(sources: FeedSources): Promise<FeedItem[]> {
  const all: FeedItem[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_FEED_PAGES; page++) {
    const result = await sources.listFeedItems({
      isPublicRequest: false,
      limit: 50,
      ...(cursor === undefined ? {} : { cursor }),
    });
    all.push(...result.items);
    if (result.nextCursor === null) {
      break;
    }
    cursor = result.nextCursor;
  }
  return all;
}

/**
 * Builds one batch of the feed: every visible card (up to {@link MAX_FEED_PAGES} pages), filtered to
 * one category when asked, then to a keyword in the note text or heading when one is given, shuffled
 * in the visit's order, then the {@link BATCH_SIZE} cards from `offset`. Each card gets its category
 * name and note heading. Each source is looked up once. Notes are loaded for the whole tab only when
 * searching, and otherwise only for the sources in this batch.
 *
 * @param sources - The feed engine and the database queries.
 * @param request - The category (a stored source name, or null for all), the visit's seed, how many
 * cards have already been shown, and an optional keyword that stays on this tab.
 * @returns The cards, the total for this filter, and the categories.
 */
export async function buildFeedBatch(
  sources: FeedSources,
  request: { category: string | null; seed: number; offset: number; query?: string },
): Promise<FeedBatch> {
  const visible = await collectVisibleCards(sources);
  const sourceIds = [...new Set(visible.map((card) => card.sourceId))];
  const names = new Map<string, string>();
  await Promise.all(
    sourceIds.map(async (id) => {
      names.set(id, (await sources.getSource(id))?.name ?? "");
    }),
  );

  const counts = new Map<string, number>();
  for (const card of visible) {
    const name = names.get(card.sourceId) ?? "";
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const categories = [...counts.entries()]
    .map(([name, count]) => ({ name, label: displaySourceName(name), count }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const filtered =
    request.category === null ? visible : visible.filter((card) => names.get(card.sourceId) === request.category);
  const query = request.query?.trim() ?? "";
  const titles = new Map<string, string | null>();
  let matched = filtered;
  if (query !== "") {
    await Promise.all(
      [...new Set(filtered.map((card) => card.sourceId))].map(async (id) => {
        for (const note of await sources.getNotes(id)) {
          titles.set(note.id, note.title);
        }
      }),
    );
    const searchable = filtered.map((card) => toSearchable(card, names, titles));
    const ids = new Set(searchOpenTab(searchable, request.category, query).map((note) => note.id));
    matched = filtered.filter((card) => ids.has(card.id));
  }
  const ordered = shuffled(matched, seededRandom(request.seed));
  const batch = ordered.slice(request.offset, request.offset + BATCH_SIZE);

  if (query === "") {
    await Promise.all(
      [...new Set(batch.map((card) => card.sourceId))].map(async (id) => {
        for (const note of await sources.getNotes(id)) {
          titles.set(note.id, note.title);
        }
      }),
    );
  }

  return {
    cards: batch.map((card) => ({
      id: card.id,
      noteId: card.noteId,
      cardType: card.cardType,
      content: card.content,
      reviewCount: card.reviewCount,
      sourceName: displaySourceName(names.get(card.sourceId) ?? ""),
      noteTitle: titles.get(card.noteId) ?? null,
      pictureUrl: null,
    })),
    total: matched.length,
    categories,
  };
}

function toSearchable(card: FeedItem, names: ReadonlyMap<string, string>, titles: ReadonlyMap<string, string | null>): SearchableNote {
  const category = names.get(card.sourceId) ?? "";
  return {
    id: card.id,
    content: card.content,
    noteTitle: titles.get(card.noteId) ?? null,
    category,
    categoryLabel: displaySourceName(category),
  };
}

/**
 * How many visible cards each category has, for the notes history.
 *
 * @param sources - The feed engine and the database queries.
 * @returns Card counts by source id. A category with no visible cards is missing.
 */
export async function countVisibleCards(sources: FeedSources): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const card of await collectVisibleCards(sources)) {
    counts.set(card.sourceId, (counts.get(card.sourceId) ?? 0) + 1);
  }
  return counts;
}

/**
 * Every visible card with its heading and category, for the picture picker's search and for naming
 * the cards a picture is already on. This reads every tab, not the one open on the page.
 *
 * @param sources - The feed engine and the database queries.
 * @returns The notes, in feed order.
 */
export async function listSearchableCards(sources: FeedSources): Promise<SearchableNote[]> {
  const visible = await collectVisibleCards(sources);
  const sourceIds = [...new Set(visible.map((card) => card.sourceId))];
  const names = new Map<string, string>();
  const titles = new Map<string, string | null>();
  await Promise.all(
    sourceIds.map(async (id) => {
      names.set(id, (await sources.getSource(id))?.name ?? "");
      for (const note of await sources.getNotes(id)) {
        titles.set(note.id, note.title);
      }
    }),
  );
  return visible.map((card) => toSearchable(card, names, titles));
}

/**
 * Gives each card its picture when one was explicitly linked to it. A picture with no link stays off
 * every card, whatever its storage path says.
 *
 * @param cards - The batch's cards.
 * @param pictures - Stored pictures and the cards they are on.
 * @returns The cards with `pictureUrl` set.
 */
export function attachPictures(
  cards: readonly CardView[],
  pictures: readonly { key: string; cardIds: readonly string[] }[],
): CardView[] {
  return cards.map((card) => {
    const key = pictureForLinkedCard(card.id, pictures);
    return { ...card, pictureUrl: key === null ? null : `/media/${key}` };
  });
}

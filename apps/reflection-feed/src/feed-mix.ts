import type { FeedItem, Note, Source } from "@recallfeed/core";

/** How many cards one visit shows. */
export const MIX_SIZE = 12;

/**
 * How many pages of 50 cards a visit reads before shuffling. Each page is one database request, and a
 * free-plan Worker may make 50 requests per visit, so this stays well under it.
 */
export const MAX_MIX_PAGES = 4;

/** A card with what the page shows above it: where it came from, and the heading it sat under. */
export type MixedCard = FeedItem & { sourceName: string; noteTitle: string | null };

/** The part of the feed engine the mix needs. `FeedEngine` satisfies it. */
export type FeedReader = {
  listFeedItems(options: { isPublicRequest: boolean; limit: number; cursor?: string; strategy?: string }): Promise<{
    items: FeedItem[];
    nextCursor: string | null;
  }>;
};

/** Looks up a card's source and its notes. Production passes the database's own query functions. */
export type CardLookups = {
  getSource(id: string): Promise<Source | null>;
  getNotes(sourceId: string): Promise<Note[]>;
};

/** A number in [0, 1). Production uses {@link cryptoRandom}; tests pass a fixed sequence. */
export type RandomSource = () => number;

/** A uniform random number in [0, 1) from the Web Crypto API. */
export function cryptoRandom(): number {
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  return (buffer[0] ?? 0) / 2 ** 32;
}

/**
 * A copy of `items` in random order (Fisher-Yates). Every order is equally likely.
 *
 * @param items - The items to shuffle. Not modified.
 * @param random - The random source.
 * @returns The shuffled copy.
 */
export function shuffled<T>(items: readonly T[], random: RandomSource = cryptoRandom): T[] {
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
 * A source's name as shown on a card: the uploaded file name, made readable.
 * `easypeasy-notes` becomes "Easypeasy notes" and `bible_study` becomes "Bible study".
 *
 * @param name - The stored source name.
 * @returns The display name.
 */
export function displaySourceName(name: string): string {
  const words = name.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return words === "" ? "Notes" : words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Reads the visible cards (up to {@link MAX_MIX_PAGES} pages), shuffles them and keeps
 * {@link MIX_SIZE}, so each visit shows a different mix from every file. Snoozed cards are already
 * left out by the feed engine.
 *
 * @param reader - The feed engine.
 * @param random - The random source.
 * @returns The cards to show, in display order.
 */
export async function pickMix(reader: FeedReader, random: RandomSource = cryptoRandom): Promise<FeedItem[]> {
  const all: FeedItem[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_MIX_PAGES; page++) {
    const result = await reader.listFeedItems({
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
  return shuffled(all, random).slice(0, MIX_SIZE);
}

/**
 * Adds each card's source name and note heading. Each source is looked up once, however many of its
 * cards are shown. A card whose source or note is missing still shows, under "Notes" with no heading.
 *
 * @param cards - The cards to label.
 * @param lookups - The source and note queries.
 * @returns The labelled cards, in the same order.
 */
export async function labelCards(cards: readonly FeedItem[], lookups: CardLookups): Promise<MixedCard[]> {
  const sourceIds = [...new Set(cards.map((card) => card.sourceId))];
  const names = new Map<string, string>();
  const titles = new Map<string, string | null>();
  await Promise.all(
    sourceIds.map(async (id) => {
      const [source, notes] = await Promise.all([lookups.getSource(id), lookups.getNotes(id)]);
      names.set(id, displaySourceName(source?.name ?? ""));
      for (const note of notes) {
        titles.set(note.id, note.title);
      }
    }),
  );
  return cards.map((card) => ({
    ...card,
    sourceName: names.get(card.sourceId) ?? "Notes",
    noteTitle: titles.get(card.noteId) ?? null,
  }));
}

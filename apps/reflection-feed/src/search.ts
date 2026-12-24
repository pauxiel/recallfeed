/** The longest search the feed and the card picker accept. */
export const MAX_SEARCH_LENGTH = 200;

/** How many cards the picture picker's keyword box shows. */
export const SEARCH_RESULT_LIMIT = 20;

/** A note the feed can search: its text, its heading, and the tab it belongs to. */
export type SearchableNote = {
  id: string;
  content: string;
  noteTitle: string | null;
  /** The stored category name. This is the tab id, not the label on the tag. */
  category: string;
  /** The category as shown on a tag or a search result. */
  categoryLabel: string;
};

/** One card the picture picker can offer. */
export type CardSearchHit = {
  id: string;
  /** The heading, or a short piece of the note when there is no heading. */
  name: string;
  /** The category label. The picker searches every tab and shows this on each result. */
  category: string;
  snippet: string;
};

/**
 * Whether a note matches a keyword in its text or its small heading. The match is a case-insensitive
 * substring. An empty query matches nothing; the caller decides what an empty box means.
 *
 * @param content - The note text on the card.
 * @param heading - The small heading, if the note has one.
 * @param query - The keyword, already trimmed by the caller or not.
 * @returns True when the text or the heading contains the keyword.
 */
export function matchesNoteText(content: string, heading: string | null, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === "") {
    return false;
  }
  if (content.toLowerCase().includes(needle)) {
    return true;
  }
  return heading !== null && heading.toLowerCase().includes(needle);
}

/**
 * Notes on the tab that is open. `null` is the All tab, which searches every note. Any other tab
 * searches only that category. An empty query leaves the tab unfiltered.
 *
 * @param notes - Every searchable note.
 * @param tab - The stored category name, or null for All.
 * @param query - The keyword. Blank means no keyword filter.
 * @returns The notes that belong on this tab and match the keyword.
 */
export function searchOpenTab(notes: readonly SearchableNote[], tab: string | null, query: string): SearchableNote[] {
  const scoped = tab === null || tab.trim() === "" ? notes : notes.filter((note) => note.category === tab);
  const needle = query.trim();
  if (needle === "") {
    return [...scoped];
  }
  return scoped.filter((note) => matchesNoteText(note.content, note.noteTitle, needle));
}

/** A note reduced to one line, cut off when it is longer than `max`. */
export function noteSnippet(content: string, max = 120): string {
  const flat = content.replace(/\s+/g, " ").trim();
  if (flat.length <= max) {
    return flat;
  }
  return `${flat.slice(0, max - 1)}…`;
}

/**
 * The name of a card: its heading when it has one, otherwise a short piece of the note.
 * A category, when given, is added so two cards with the same heading can be told apart.
 *
 * @param card - The heading and the note text.
 * @param category - The category label, if it should be part of the name.
 * @returns The name.
 */
export function cardName(card: { noteTitle: string | null; content: string }, category?: string): string {
  const heading = card.noteTitle?.trim() ?? "";
  const base = heading !== "" ? heading : noteSnippet(card.content, 80);
  const titled = base === "" ? "Untitled card" : base;
  const label = category?.trim() ?? "";
  return label === "" ? titled : `${titled} (${label})`;
}

/**
 * Cards for the picture picker. This searches every note, not the tab that is open, and each result
 * carries its category. An empty keyword returns nothing, so the box does not dump the whole feed.
 *
 * @param notes - Every searchable note.
 * @param query - The keyword.
 * @param limit - How many results to return.
 * @returns The matches, in the order given, each with its category.
 */
export function searchCardsForPicture(
  notes: readonly SearchableNote[],
  query: string,
  limit = SEARCH_RESULT_LIMIT,
): CardSearchHit[] {
  const needle = query.trim();
  if (needle === "") {
    return [];
  }
  return notes
    .filter((note) => matchesNoteText(note.content, note.noteTitle, needle))
    .slice(0, limit)
    .map((note) => ({
      id: note.id,
      name: cardName({ noteTitle: note.noteTitle, content: note.content }),
      category: note.categoryLabel,
      snippet: noteSnippet(note.content),
    }));
}

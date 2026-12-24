import type { CardView } from "./feed-mix";

/** The part of an edit or delete that changes the cards on the page. */
export type FeedChange = {
  /** The note the edited or deleted card came from. */
  noteId: string;
  /** Cards to take off the page. */
  removedCardIds: readonly string[];
  /** Cards to add in their place. */
  newCards: readonly CardView[];
  /** The kept note's new heading, or null. */
  keptTitle: string | null;
};

/**
 * The cards after an edit or delete: removed cards go, new cards take the place of the first removed
 * one (or follow the kept note's cards), and a kept note's cards get its new heading. The rest of the
 * feed keeps its order.
 *
 * @param cards - The cards on the page.
 * @param change - What the server changed.
 * @returns The new list.
 */
export function applyNoteChange(
  cards: readonly CardView[],
  change: FeedChange,
): CardView[] {
  const removed = new Set(change.removedCardIds);
  const retitled = cards.map((card) =>
    change.keptTitle !== null && card.noteId === change.noteId ? { ...card, noteTitle: change.keptTitle } : card,
  );
  let at = retitled.findIndex((card) => removed.has(card.id));
  if (at === -1) {
    const last = retitled.map((card) => card.noteId).lastIndexOf(change.noteId);
    at = last === -1 ? 0 : last + 1;
  }
  const known = new Set(retitled.map((card) => card.id));
  const fresh = change.newCards.filter((card) => !known.has(card.id));
  const before = retitled.slice(0, at).filter((card) => !removed.has(card.id));
  const after = retitled.slice(at).filter((card) => !removed.has(card.id));
  return [...before, ...fresh, ...after];
}

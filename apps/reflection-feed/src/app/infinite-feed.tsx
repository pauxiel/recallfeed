"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { CardView } from "../feed-mix";
import { loadMoreCards } from "./actions";
import type { NoteChange } from "./actions";
import { applyNoteChange } from "../feed-changes";
import { FeedCard } from "./feed-card";

type Props = {
  initialCards: CardView[];
  total: number;
  seed: number;
  category: string | null;
  query: string;
  shuffleHref: string;
};

/** Lets a card update the feed after its note was edited or deleted. */
const FeedChangesContext = createContext<((change: NoteChange) => void) | null>(null);

/** The feed's update function. Only rendered inside {@link InfiniteFeed}. */
export function useFeedChanges(): (change: NoteChange) => void {
  const apply = useContext(FeedChangesContext);
  if (!apply) {
    throw new Error("Feed is not available");
  }
  return apply;
}

/**
 * The feed list. It starts with the first batch from the server and loads the next batch when the
 * bottom comes into view (with a button as a fallback), in the same order, so nothing repeats. When
 * every card has been shown it says so and offers a new shuffle instead of scrolling forever.
 *
 * Editing or deleting a note updates the list in place. The server's order then has those old cards
 * missing, so the next batch starts that many places earlier. A new card from an edit can come back
 * from the server later; it is already on the page, so it is skipped.
 */
export function InfiniteFeed({ initialCards, total, seed, category, query, shuffleHref }: Props): ReactNode {
  const [cards, setCards] = useState(initialCards);
  // How many cards the server has sent, and how many of those an edit or delete has since removed.
  const [received, setReceived] = useState(initialCards.length);
  const [removed, setRemoved] = useState(0);
  // Cards an edit created on this page. They are not part of the server's order for this visit.
  const [local, setLocal] = useState<ReadonlySet<string>>(() => new Set());
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const fromServer = cards.filter((card) => !local.has(card.id)).length;
  const done = exhausted || fromServer >= total - removed;

  const applyChange = useCallback(
    (change: NoteChange) => {
      const ids = new Set(cards.map((card) => card.id));
      setRemoved((count) => count + change.removedCardIds.filter((id) => ids.has(id) && !local.has(id)).length);
      setLocal(new Set([...local, ...change.newCards.map((card) => card.id).filter((id) => !ids.has(id))]));
      setCards(applyNoteChange(cards, change));
    },
    [cards, local],
  );

  const loadMore = useCallback(async () => {
    if (loading || done) {
      return;
    }
    setLoading(true);
    setFailed(false);
    try {
      const next = await loadMoreCards(category, seed, Math.max(0, received - removed), query);
      if (next.length === 0) {
        setExhausted(true);
      } else {
        setReceived((count) => count + next.length);
        setCards((current) => [...current, ...next.filter((card) => !current.some((c) => c.id === card.id))]);
      }
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [loading, done, category, seed, query, received, removed]);

  useEffect(() => {
    const target = sentinel.current;
    if (!target || done || failed) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadMore();
        }
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [loadMore, done, failed]);

  const shown = cards.length;
  return (
    <FeedChangesContext.Provider value={applyChange}>
      {cards.map((card) => (
        <FeedCard key={card.id} card={card} />
      ))}
      <div ref={sentinel} className="px-4 py-8 text-center sm:px-8">
        {done ? (
          <>
            <p className="font-semibold">You&rsquo;re all caught up</p>
            <p className="mt-1 text-sm text-gray-500">
              {query !== ""
                ? `You’ve seen all ${shown} matching ${shown === 1 ? "note" : "notes"}.`
                : `You’ve seen all ${shown} ${shown === 1 ? "card" : "cards"} in this mix.`}
            </p>
            <a
              href={shuffleHref}
              className="mt-4 inline-flex items-center rounded-full border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:bg-gray-100"
            >
              Shuffle again
            </a>
          </>
        ) : (
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={loading}
            className="rounded-full border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 disabled:opacity-60"
          >
            {loading ? "Loading…" : failed ? "Could not load. Try again" : "Load more"}
          </button>
        )}
      </div>
    </FeedChangesContext.Provider>
  );
}

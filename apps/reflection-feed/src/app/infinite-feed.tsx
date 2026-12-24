"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { CardView } from "../feed-mix";
import { loadMoreCards } from "./actions";
import { FeedCard } from "./feed-card";

type Props = {
  initialCards: CardView[];
  total: number;
  seed: number;
  category: string | null;
  query: string;
  shuffleHref: string;
};

/**
 * The feed list. It starts with the first batch from the server and loads the next batch when the
 * bottom comes into view (with a button as a fallback), in the same order, so nothing repeats. When
 * every card has been shown it says so and offers a new shuffle instead of scrolling forever.
 */
export function InfiniteFeed({ initialCards, total, seed, category, query, shuffleHref }: Props): ReactNode {
  const [cards, setCards] = useState(initialCards);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const done = exhausted || cards.length >= total;

  const loadMore = useCallback(async () => {
    if (loading || done) {
      return;
    }
    setLoading(true);
    setFailed(false);
    try {
      const next = await loadMoreCards(category, seed, cards.length, query);
      if (next.length === 0) {
        setExhausted(true);
      } else {
        setCards((current) => [...current, ...next.filter((card) => !current.some((c) => c.id === card.id))]);
      }
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [loading, done, category, seed, query, cards.length]);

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

  return (
    <>
      {cards.map((card) => (
        <FeedCard key={card.id} card={card} />
      ))}
      <div ref={sentinel} className="px-4 py-8 text-center sm:px-8">
        {done ? (
          <>
            <p className="font-semibold">You&rsquo;re all caught up</p>
            <p className="mt-1 text-sm text-gray-500">
              {query !== ""
                ? `You’ve seen all ${total} matching ${total === 1 ? "note" : "notes"}.`
                : `You’ve seen all ${total} ${total === 1 ? "card" : "cards"} in this mix.`}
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
    </>
  );
}

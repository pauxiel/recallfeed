import type { ReactNode } from "react";
import type { MixedCard } from "../feed-mix";
import { markReviewed } from "./actions";

// Soft colours for the round source badge, picked by source name so a file keeps its colour.
const BADGE_COLOURS = [
  "bg-indigo-100 text-indigo-700",
  "bg-amber-100 text-amber-800",
  "bg-emerald-100 text-emerald-700",
  "bg-rose-100 text-rose-700",
  "bg-sky-100 text-sky-700",
  "bg-violet-100 text-violet-700",
] as const;

function badgeColour(name: string): string {
  let hash = 0;
  for (const char of name) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return BADGE_COLOURS[hash % BADGE_COLOURS.length] ?? BADGE_COLOURS[0];
}

/**
 * One card, laid out like a post: a round badge and the source name, the heading the note sat under in
 * small grey text, the note itself, and a *Mark reviewed* button. Highlight cards show as a quote.
 */
export function FeedCard({ card }: { card: MixedCard }): ReactNode {
  const isHighlight = card.cardType === "highlight";
  return (
    <article className="border-b border-gray-200 px-4 py-5 sm:px-8">
      <header className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${badgeColour(card.sourceName)}`}
        >
          {card.sourceName.charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{card.sourceName}</p>
          {card.noteTitle ? <p className="truncate text-xs text-gray-400">{card.noteTitle}</p> : null}
        </div>
        <span className="shrink-0 rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs text-gray-500">
          {isHighlight ? "Highlight" : "Note"}
        </span>
      </header>

      {isHighlight ? (
        <blockquote className="mt-3 border-l-4 border-indigo-200 pl-4 text-[15px] leading-relaxed whitespace-pre-wrap text-gray-700 italic">
          {card.content}
        </blockquote>
      ) : (
        <p className="mt-3 text-[15px] leading-relaxed whitespace-pre-wrap text-gray-800">{card.content}</p>
      )}

      <footer className="mt-4 flex items-center justify-between">
        <span className="text-xs text-gray-400">
          Reviewed {card.reviewCount} {card.reviewCount === 1 ? "time" : "times"}
        </span>
        <form action={markReviewed}>
          <input type="hidden" name="id" value={card.id} />
          <button
            type="submit"
            className="rounded-full border border-gray-200 px-3 py-1 text-sm text-gray-600 hover:bg-gray-100 active:bg-gray-200"
          >
            Mark reviewed
          </button>
        </form>
      </footer>
    </article>
  );
}

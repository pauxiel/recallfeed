import type { ReactNode } from "react";
import type { CardView } from "../feed-mix";
import { CategoryIcon, badgeColour } from "./category-icon";
import { ReviewControl } from "./review-control";

/**
 * One card, laid out like a post: a round category icon and the category name, the heading the note
 * sat under in small grey text, a picture when the card has one, the note itself, and the review count
 * with *Mark reviewed*.
 * Highlight cards show as a quote. Used for the first screen and for batches loaded while scrolling.
 */
export function FeedCard({ card }: { card: CardView }): ReactNode {
  const isHighlight = card.cardType === "highlight";
  return (
    <article className="border-b border-gray-200 px-4 py-5 sm:px-8">
      <header className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${badgeColour(card.sourceName)}`}
        >
          <CategoryIcon name={card.sourceName} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{card.sourceName}</p>
          {card.noteTitle ? <p className="truncate text-xs text-gray-400">{card.noteTitle}</p> : null}
        </div>
        <span className="shrink-0 rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs text-gray-500">
          {isHighlight ? "Highlight" : "Note"}
        </span>
      </header>

      {card.pictureUrl ? (
        // A plain img keeps the picture private (served by this Worker behind Access) and lazy-loaded.
        <img
          src={card.pictureUrl}
          alt=""
          loading="lazy"
          decoding="async"
          className="mt-3 aspect-[16/9] w-full rounded-lg bg-gray-100 object-cover"
        />
      ) : null}

      {isHighlight ? (
        <blockquote className="mt-3 border-l-4 border-indigo-200 pl-4 text-[15px] leading-relaxed whitespace-pre-wrap text-gray-700 italic">
          {card.content}
        </blockquote>
      ) : (
        <p className="mt-3 text-[15px] leading-relaxed whitespace-pre-wrap text-gray-800">{card.content}</p>
      )}

      <ReviewControl id={card.id} initialCount={card.reviewCount} />
    </article>
  );
}

import type { ReactNode } from "react";
import type { CardView } from "../feed-mix";
import { cardName } from "../search";
import { CardPicture } from "./card-picture";
import { CategoryIcon, badgeColour } from "./category-icon";
import { ReviewControl } from "./review-control";

/**
 * One card, laid out like a post: a round category icon and the category name, the heading the note
 * sat under in small grey text, a picture when one was chosen, the note itself, and the review count
 * with *Mark reviewed*. The picture can be added, replaced, or removed.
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

      <CardPicture cardId={card.id} cardName={cardName({ noteTitle: card.noteTitle, content: card.content }, card.sourceName)} />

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

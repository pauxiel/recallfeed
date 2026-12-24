"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import type { CardView } from "../feed-mix";
import { cardName } from "../search";
import { CardPicture } from "./card-picture";
import { CategoryIcon, badgeColour } from "./category-icon";
import { NoteEditForm } from "./note-edit-form";
import { ReviewControl } from "./review-control";
import { deleteCardNote } from "./actions";
import { useFeedChanges } from "./infinite-feed";
import { usePictureSession } from "./picture-session";

const QUIET = "rounded-full border border-gray-200 px-3 py-1 text-sm text-gray-600 hover:bg-gray-100 disabled:opacity-60";

/**
 * One card, laid out like a post: a round category icon and the category name, the heading the note
 * sat under in small grey text, a picture when one was chosen, the note itself, and the review count
 * with *Mark reviewed*. The picture can be added, replaced, or removed. The ⋯ menu edits or deletes
 * the note the card came from. Highlight cards show as a quote. Used for the first screen and for
 * batches loaded while scrolling.
 */
export function FeedCard({ card }: { card: CardView }): ReactNode {
  const isHighlight = card.cardType === "highlight";
  const applyChange = useFeedChanges();
  const { applyLinks } = usePictureSession();
  const [mode, setMode] = useState<"view" | "menu" | "edit" | "delete">("view");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const onDelete = async (): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await deleteCardNote(card.id);
      if (result.ok) {
        applyLinks(result.links);
        applyChange(result);
        return;
      }
      setNotice(result.message);
    } catch {
      setNotice("Could not delete the note. Try again.");
    } finally {
      setBusy(false);
    }
  };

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
        <div className="relative shrink-0">
          <button
            type="button"
            aria-label="Note options"
            aria-expanded={mode === "menu"}
            onClick={() => setMode(mode === "menu" ? "view" : "menu")}
            className="flex h-8 w-8 items-center justify-center rounded-full text-lg leading-none text-gray-400 hover:bg-gray-100 hover:text-gray-700"
          >
            ⋯
          </button>
          {mode === "menu" ? (
            <div role="menu" className="absolute right-0 z-10 mt-1 w-40 rounded-md border border-gray-200 bg-white py-1 shadow-md">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMode("edit");
                  setNotice(null);
                }}
                className="block w-full px-3 py-2 text-left text-sm hover:bg-gray-100"
              >
                Edit note
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMode("delete");
                  setNotice(null);
                }}
                className="block w-full px-3 py-2 text-left text-sm text-rose-700 hover:bg-gray-100"
              >
                Delete note
              </button>
            </div>
          ) : null}
        </div>
      </header>

      {mode === "delete" ? (
        <div role="alertdialog" aria-label="Delete note" className="mt-3 space-y-2 rounded-md border border-rose-200 bg-rose-50 p-3">
          <p className="text-sm text-rose-900">
            Delete this note? Every card made from it goes too, with its review count. Its picture stays in the library. This
            cannot be undone.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void onDelete()}
              className="rounded-full bg-rose-700 px-3 py-1 text-sm text-white hover:bg-rose-800 disabled:opacity-60"
            >
              {busy ? "Deleting…" : "Delete note"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setMode("view");
                setNotice(null);
              }}
              className={QUIET}
            >
              Cancel
            </button>
          </div>
          {notice ? (
            <p role="status" className="text-sm text-rose-700">
              {notice}
            </p>
          ) : null}
        </div>
      ) : null}

      <CardPicture cardId={card.id} cardName={cardName({ noteTitle: card.noteTitle, content: card.content }, card.sourceName)} />

      {mode === "edit" ? (
        <NoteEditForm
          cardId={card.id}
          onCancel={() => setMode("view")}
          onSaved={(change) => {
            applyLinks(change.links);
            applyChange(change);
            setMode("view");
            // Shown only when this card stays (only the heading changed); a replaced card leaves the page.
            setNotice(change.message);
          }}
        />
      ) : isHighlight ? (
        <blockquote className="mt-3 border-l-4 border-indigo-200 pl-4 text-[15px] leading-relaxed whitespace-pre-wrap text-gray-700 italic">
          {card.content}
        </blockquote>
      ) : (
        <p className="mt-3 text-[15px] leading-relaxed whitespace-pre-wrap text-gray-800">{card.content}</p>
      )}

      {mode === "view" && notice ? (
        <p role="status" className="mt-2 text-sm text-emerald-700">
          {notice}
        </p>
      ) : null}

      <ReviewControl id={card.id} initialCount={card.reviewCount} />
    </article>
  );
}

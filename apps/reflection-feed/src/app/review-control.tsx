"use client";

import { useState, useTransition } from "react";
import type { ReactNode } from "react";
import { reviewCard } from "./actions";

/**
 * The review count and the *Mark reviewed* button. The new count comes back from the server and is
 * shown in place, so the feed keeps its order and scroll position.
 */
export function ReviewControl({ id, initialCount }: { id: string; initialCount: number }): ReactNode {
  const [count, setCount] = useState(initialCount);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  const onReview = (): void => {
    setFailed(false);
    startTransition(async () => {
      try {
        setCount((await reviewCard(id)).reviewCount);
      } catch {
        setFailed(true);
      }
    });
  };

  return (
    <footer className="mt-4 flex items-center justify-between">
      <span className="text-xs text-gray-400" aria-live="polite">
        {failed ? "Could not save. Try again." : `Reviewed ${count} ${count === 1 ? "time" : "times"}`}
      </span>
      <button
        type="button"
        onClick={onReview}
        disabled={pending}
        className="rounded-full border border-gray-200 px-3 py-1 text-sm text-gray-600 hover:bg-gray-100 active:bg-gray-200 disabled:opacity-60"
      >
        {pending ? "Saving…" : "Mark reviewed"}
      </button>
    </footer>
  );
}

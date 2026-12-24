"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { MAX_PICTURE_CARDS } from "../pictures";
import { attachCardPicture, removeCardPicture } from "./actions";
import { usePictureSession } from "./picture-session";

const QUIET = "rounded-full border border-gray-200 px-3 py-1 text-sm text-gray-600 hover:bg-gray-100 disabled:opacity-60";

/**
 * The picture on one card, and a small *Picture* button that opens the controls to add, replace, or
 * remove it. The controls show the library as thumbnails so the owner can see what they pick. A card
 * holds one picture. Replace swaps that one. Remove leaves the file in the library. A picture already
 * on {@link MAX_PICTURE_CARDS} other cards is shown but cannot be picked.
 */
export function CardPicture({ cardId, cardName }: { cardId: string; cardName: string }): ReactNode {
  const { library, pictureUrlFor, applyAttach, applyUnlink } = usePictureSession();
  const url = pictureUrlFor(cardId);
  const currentKey = url?.startsWith("/media/") ? url.slice("/media/".length) : null;
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const onPick = async (pictureKey: string): Promise<void> => {
    if (pictureKey === currentKey) {
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const result = await attachCardPicture(pictureKey, cardId);
      setNotice({ ok: result.ok, message: result.message });
      if (result.ok && result.pictureKey) {
        applyAttach(result.pictureKey, cardId, cardName, result.cardIds, result.unlinkedKeys);
        setOpen(false);
      }
    } catch {
      setNotice({ ok: false, message: "Could not update the picture. Try again." });
    } finally {
      setBusy(false);
    }
  };

  const onRemove = async (): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await removeCardPicture(cardId);
      setNotice({ ok: result.ok, message: result.message });
      if (result.ok && result.pictureKey) {
        applyUnlink(result.pictureKey, result.cardIds);
        setOpen(false);
      }
    } catch {
      setNotice({ ok: false, message: "Could not remove the picture. Try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3">
      {url ? (
        // A plain img keeps the picture private (served by this Worker behind Access) and lazy-loaded.
        <img src={url} alt="" loading="lazy" decoding="async" className="aspect-[16/9] w-full rounded-lg bg-gray-100 object-cover" />
      ) : null}
      <div className="mt-2 flex justify-end">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setOpen((value) => !value);
            setNotice(null);
          }}
          className="rounded-full px-2 py-0.5 text-xs text-gray-400 hover:bg-gray-100 hover:text-gray-600"
        >
          {open ? "Close" : url ? "Change picture" : "Add picture"}
        </button>
      </div>
      {open ? (
        <div className="mt-2 space-y-3 rounded-md border border-gray-200 bg-gray-50 p-3">
          {library.length === 0 ? (
            <p className="text-sm text-gray-500">The photo library is empty. Add pictures under Add notes or pictures → Pictures.</p>
          ) : (
            <>
              <p className="text-xs text-gray-500">{url ? "Tap a picture to replace this one." : "Tap a picture to put it on this card."}</p>
              <ul className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
                {library.map((item) => {
                  const isCurrent = item.key === currentKey;
                  const full = !isCurrent && item.cardIds.length >= MAX_PICTURE_CARDS;
                  return (
                    <li key={item.key}>
                      <button
                        type="button"
                        disabled={busy || isCurrent || full}
                        onClick={() => void onPick(item.key)}
                        title={full ? `Already on ${MAX_PICTURE_CARDS} cards: ${item.label}` : item.label}
                        className={`block w-full overflow-hidden rounded-md border-2 ${isCurrent ? "border-gray-900" : "border-transparent"} disabled:cursor-not-allowed`}
                      >
                        <img
                          src={`/media/${item.key}`}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className={`aspect-[4/3] w-full bg-gray-100 object-cover ${full ? "opacity-40" : ""}`}
                        />
                      </button>
                      <p className="mt-1 truncate text-[11px] text-gray-500">
                        {isCurrent ? "On this card" : full ? `On ${MAX_PICTURE_CARDS} cards` : item.label}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {url ? (
            <button type="button" disabled={busy} onClick={() => void onRemove()} className={QUIET}>
              {busy ? "Saving…" : "Remove picture from this card"}
            </button>
          ) : busy ? (
            <p className="text-sm text-gray-500">Saving…</p>
          ) : null}
        </div>
      ) : null}
      {notice ? (
        <p role="status" className={`mt-2 text-sm ${notice.ok ? "text-emerald-700" : "text-rose-700"}`}>
          {notice.message}
        </p>
      ) : null}
    </div>
  );
}

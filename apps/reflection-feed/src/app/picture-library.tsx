"use client";

import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { MAX_PICTURE_CARDS, NO_CARD_PICKED_LABEL } from "../pictures";
import { cardName } from "../search";
import type { CardSearchHit } from "../search";
import { attachCardPicture, deleteLibraryPicture, findCards } from "./actions";
import { usePictureSession } from "./picture-session";

const FIELD = "block w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm";
const BUTTON = "rounded-full bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60";
const QUIET = "rounded-full border border-gray-200 px-3 py-1 text-sm text-gray-600 hover:bg-gray-100 disabled:opacity-60";

/**
 * The photo library. Pictures with no card sit under {@link NO_CARD_PICKED_LABEL}. A keyword box
 * searches every note and shows the category on each result, then puts the selected picture on the
 * chosen card. Deleting asks for confirmation, then removes the file and every link.
 */
export function PictureLibrary({ focusKey }: { focusKey: string | null }): ReactNode {
  const { library, applyAttach, applyDelete } = usePictureSession();
  const [selected, setSelected] = useState<string | null>(focusKey);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [keyword, setKeyword] = useState("");
  const [hits, setHits] = useState<CardSearchHit[]>([]);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (focusKey) {
      setSelected(focusKey);
    }
  }, [focusKey]);

  const active = library.some((item) => item.key === selected)
    ? selected
    : (library.find((item) => item.cardIds.length === 0)?.key ?? library[0]?.key ?? null);
  const chosen = library.find((item) => item.key === active) ?? null;
  const unattached = library.filter((item) => item.cardIds.length === 0 || item.cardIds.length > MAX_PICTURE_CARDS);
  const attached = library.filter((item) => item.cardIds.length > 0 && item.cardIds.length <= MAX_PICTURE_CARDS);

  const onSearch = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const needle = keyword.trim();
    if (needle === "") {
      setHits([]);
      setNotice({ ok: false, message: "Type a word from the note or its heading." });
      return;
    }
    setSearching(true);
    setNotice(null);
    try {
      const found = await findCards(needle);
      setHits(found);
      setNotice(found.length === 0 ? { ok: false, message: "No notes match." } : null);
    } catch {
      setNotice({ ok: false, message: "Could not search. Try again." });
    } finally {
      setSearching(false);
    }
  };

  const onUse = async (hit: CardSearchHit): Promise<void> => {
    if (!active) {
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const result = await attachCardPicture(active, hit.id);
      setNotice({ ok: result.ok, message: result.message });
      if (result.ok && result.pictureKey) {
        applyAttach(
          result.pictureKey,
          hit.id,
          cardName({ noteTitle: hit.name, content: hit.snippet }, hit.category),
          result.cardIds,
          result.unlinkedKeys,
        );
      }
    } catch {
      setNotice({ ok: false, message: "Could not add the picture. Try again." });
    } finally {
      setBusy(false);
    }
  };

  const onDelete = async (key: string): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await deleteLibraryPicture(key);
      setNotice({ ok: result.ok, message: result.message });
      if (result.ok && result.pictureKey) {
        applyDelete(result.pictureKey);
        setConfirming(null);
        if (selected === key) {
          setSelected(null);
        }
      }
    } catch {
      setNotice({ ok: false, message: "Could not delete the picture. Try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Photo library" className="space-y-4 border-t border-gray-200 pt-4">
      <div>
        <h3 className="text-sm font-medium">Photo library</h3>
        <p className="mt-1 text-xs text-gray-400">Every picture you have added. This is the photo history. Nothing else is kept.</p>
      </div>
      {library.length === 0 ? (
        <p className="text-sm text-gray-500">No pictures yet. Added pictures stay here until you pick a card.</p>
      ) : (
        <div className="max-h-80 space-y-4 overflow-y-auto">
          {unattached.length > 0 ? (
            <div aria-label={NO_CARD_PICKED_LABEL} className="space-y-2">
              <h4 className="text-sm font-medium text-gray-700">{NO_CARD_PICKED_LABEL}</h4>
              {unattached.map((item) => (
                <PictureRow
                  key={item.key}
                  itemKey={item.key}
                  label={item.label}
                  selected={item.key === active}
                  confirming={confirming === item.key}
                  busy={busy || searching}
                  onSelect={() => setSelected(item.key)}
                  onAskDelete={() => setConfirming(item.key)}
                  onCancelDelete={() => setConfirming(null)}
                  onDelete={() => void onDelete(item.key)}
                />
              ))}
            </div>
          ) : null}
          {attached.length > 0 ? (
            <div className="space-y-2">
              <h4 className="text-sm font-medium text-gray-700">On a card</h4>
              {attached.map((item) => (
                <PictureRow
                  key={item.key}
                  itemKey={item.key}
                  label={item.label}
                  selected={item.key === active}
                  confirming={confirming === item.key}
                  busy={busy || searching}
                  onSelect={() => setSelected(item.key)}
                  onAskDelete={() => setConfirming(item.key)}
                  onCancelDelete={() => setConfirming(null)}
                  onDelete={() => void onDelete(item.key)}
                />
              ))}
            </div>
          ) : null}
        </div>
      )}

      {chosen ? (
        <form onSubmit={(event) => void onSearch(event)} className="space-y-3 rounded-md border border-gray-200 bg-white p-3">
          <div className="flex items-center gap-3">
            <img src={`/media/${chosen.key}`} alt="" className="h-12 w-16 shrink-0 rounded-md bg-gray-100 object-cover" />
            <div className="min-w-0">
              <p className="text-sm font-medium">Find a card for this picture</p>
              <p className="truncate text-xs text-gray-500">{chosen.label}</p>
            </div>
          </div>
          <label className="block text-sm text-gray-600">
            Keyword
            <input
              type="search"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="Search all notes"
              maxLength={200}
              className={`${FIELD} mt-1`}
            />
          </label>
          <p className="text-xs text-gray-400">Searches every note, in the text and the heading, and shows the category on each result.</p>
          <button type="submit" disabled={busy || searching} className={BUTTON}>
            {searching ? "Searching…" : "Search"}
          </button>
          {hits.length > 0 ? (
            <ul className="space-y-2">
              {hits.map((hit) => (
                <li key={hit.id} className="flex items-start justify-between gap-3 rounded-md border border-gray-200 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{hit.name}</p>
                    <p className="text-xs text-gray-500">{hit.category}</p>
                    {hit.snippet !== hit.name ? <p className="truncate text-xs text-gray-400">{hit.snippet}</p> : null}
                  </div>
                  <button type="button" disabled={busy || searching} onClick={() => void onUse(hit)} className={QUIET}>
                    Use this card
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {notice ? (
            <p role="status" className={`text-sm ${notice.ok ? "text-emerald-700" : "text-rose-700"}`}>
              {notice.message}
            </p>
          ) : null}
        </form>
      ) : null}
    </section>
  );
}

function PictureRow({
  itemKey,
  label,
  selected,
  confirming,
  busy,
  onSelect,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: {
  itemKey: string;
  label: string;
  selected: boolean;
  confirming: boolean;
  busy: boolean;
  onSelect: () => void;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
}): ReactNode {
  return (
    <div className={`flex gap-3 rounded-md border bg-white p-2 ${selected ? "border-gray-900" : "border-gray-200"}`}>
      <button type="button" onClick={onSelect} className="shrink-0" aria-pressed={selected}>
        <img src={`/media/${itemKey}`} alt="" className="h-16 w-24 rounded-md bg-gray-100 object-cover" />
      </button>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-gray-700">{label}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={onSelect} className={QUIET}>
            {selected ? "Selected" : "Choose"}
          </button>
          {confirming ? (
            <>
              <p className="w-full text-xs text-gray-600">Delete this picture from the library and from every card?</p>
              <button type="button" disabled={busy} onClick={onDelete} className="rounded-full bg-rose-700 px-3 py-1 text-sm text-white hover:bg-rose-800 disabled:opacity-60">
                Confirm delete
              </button>
              <button type="button" disabled={busy} onClick={onCancelDelete} className={QUIET}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" disabled={busy} onClick={onAskDelete} className={QUIET}>
              Delete
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { MAX_EDIT_CHARS, MAX_EDIT_TITLE_CHARS } from "../note-edits";
import { loadNoteForEdit, saveNoteEdit } from "./actions";
import type { NoteChange } from "./actions";

const FIELD = "block w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm";
const QUIET = "rounded-full border border-gray-200 px-3 py-1 text-sm text-gray-600 hover:bg-gray-100 disabled:opacity-60";

/**
 * The edit box for the note behind a card: its heading and its whole text (a highlight card shows only
 * part of its note). Saving replaces the note, so the note's review count starts again; changing only
 * the heading keeps it.
 */
export function NoteEditForm({
  cardId,
  onCancel,
  onSaved,
}: {
  cardId: string;
  onCancel: () => void;
  onSaved: (change: NoteChange) => void;
}): ReactNode {
  const [loaded, setLoaded] = useState<{ title: string; content: string; isHighlight: boolean } | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadNoteForEdit(cardId)
      .then((note) => {
        if (!live) {
          return;
        }
        if (note === null) {
          setMessage("This note is no longer in your feed. Reload the page.");
          return;
        }
        setLoaded(note);
        setTitle(note.title);
        setContent(note.content);
      })
      .catch(() => live && setMessage("Could not open the note. Try again."));
    return () => {
      live = false;
    };
  }, [cardId]);

  const onSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const result = await saveNoteEdit(cardId, title, content);
      if (result.ok) {
        onSaved(result);
        return;
      }
      setMessage(result.message);
    } catch {
      setMessage("Could not save the note. Your old note is unchanged. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void onSubmit(event)} aria-label="Edit note" className="mt-3 space-y-3 rounded-md border border-gray-200 bg-gray-50 p-3">
      {loaded === null && message === null ? <p className="text-sm text-gray-500">Opening the note…</p> : null}
      {loaded ? (
        <>
          {loaded.isHighlight ? (
            <p className="text-xs text-gray-500">This card is a highlight. You are editing the whole note it came from.</p>
          ) : null}
          <label className="block text-sm text-gray-600">
            Heading
            <input
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={MAX_EDIT_TITLE_CHARS}
              className={`${FIELD} mt-1`}
            />
          </label>
          <label className="block text-sm text-gray-600">
            Note
            <textarea
              value={content}
              onChange={(event) => setContent(event.target.value)}
              maxLength={MAX_EDIT_CHARS}
              rows={Math.min(16, Math.max(5, content.split("\n").length + 1))}
              className={`${FIELD} mt-1 leading-relaxed`}
            />
          </label>
          <p className="text-xs text-gray-400">
            Saving a changed note starts its review count again. Changing only the heading keeps it. A note longer than about
            1,200 characters is split into parts, like an upload.
          </p>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-full bg-gray-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60"
            >
              {busy ? "Saving…" : "Save"}
            </button>
            <button type="button" disabled={busy} onClick={onCancel} className={QUIET}>
              Cancel
            </button>
          </div>
        </>
      ) : null}
      {message ? (
        <p role="status" className="text-sm text-rose-700">
          {message}
        </p>
      ) : null}
      {loaded === null && message !== null ? (
        <button type="button" onClick={onCancel} className={QUIET}>
          Close
        </button>
      ) : null}
    </form>
  );
}

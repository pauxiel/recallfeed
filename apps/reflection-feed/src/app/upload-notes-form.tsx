"use client";

import { useActionState, useState } from "react";
import type { ReactNode } from "react";
import type { Category } from "../feed-mix";
import { CATEGORY_FROM_FILE, CATEGORY_NEW } from "../import-notes";
import type { UploadNotesState } from "../import-notes";
import { uploadNotes } from "./actions";
import { NotesHistoryPanel } from "./notes-history";
import { PictureForms } from "./picture-forms";

const TAB = "rounded-full px-3 py-1 text-sm";
const TAB_ON = `${TAB} bg-gray-900 text-white`;
const TAB_OFF = `${TAB} text-gray-600 hover:bg-gray-200`;
const FIELD =
  "block w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm";

/**
 * The add box. Paste or type notes, or choose up to five files, then pick a category: an existing
 * one, a new one, or (for files) each file's own name. The notes are arranged into cards on the server.
 * The Pictures tab adds pictures or makes AI ones (see `PictureForms`). The History tab lists categories
 * and uploads, and deletes a category (see `NotesHistoryPanel`).
 * It stays folded until opened, and the result, or what went wrong, is shown under the button.
 */
export function UploadNotesForm({
  categories,
}: {
  categories: Category[];
}): ReactNode {
  const [state, formAction, pending] = useActionState<
    UploadNotesState,
    FormData
  >(uploadNotes, null);
  const [mode, setMode] = useState<"paste" | "files" | "pictures" | "history">("paste");
  // null means "the default for this mode": each file's own name for files, the first category (or a
  // new one) for pasted notes, which have no file name.
  const [choice, setChoice] = useState<string | null>(null);
  const pasteDefault = categories[0]?.name ?? CATEGORY_NEW;
  const selected =
    mode === "files"
      ? (choice ?? CATEGORY_FROM_FILE)
      : choice === null || choice === CATEGORY_FROM_FILE
        ? pasteDefault
        : choice;

  return (
    <details
      className="group rounded-md border border-gray-200 bg-gray-50"
      open={state !== null}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 font-medium select-none">
        Add notes or pictures
        <span className="text-sm font-normal text-gray-400 group-open:hidden">
          Paste, upload, pictures or history
        </span>
      </summary>
      <div className="space-y-3 border-t border-gray-200 px-4 py-4">
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="mode" value={mode} />
          <div
            className="flex flex-wrap gap-2"
            role="tablist"
            aria-label="How to add notes"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "paste"}
              className={mode === "paste" ? TAB_ON : TAB_OFF}
              onClick={() => setMode("paste")}
            >
              Paste notes
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "files"}
              className={mode === "files" ? TAB_ON : TAB_OFF}
              onClick={() => setMode("files")}
            >
              Upload files
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "pictures"}
              className={mode === "pictures" ? TAB_ON : TAB_OFF}
              onClick={() => setMode("pictures")}
            >
              Pictures
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "history"}
              className={mode === "history" ? TAB_ON : TAB_OFF}
              onClick={() => setMode("history")}
            >
              History
            </button>
          </div>

          {mode === "pictures" || mode === "history" ? null : mode === "paste" ? (
            <label className="block text-sm text-gray-600">
              Your notes
              <textarea
                name="text"
                rows={8}
                required
                placeholder="Paste or type your notes here…"
                className={`${FIELD} mt-1`}
              />
            </label>
          ) : (
            <label className="block text-sm text-gray-600">
              Up to 5 note files (.md or .txt)
              <input
                type="file"
                name="files"
                accept=".md,.markdown,.txt,text/markdown,text/plain"
                multiple
                required
                className="mt-1 block w-full text-sm file:mr-3 file:rounded-full file:border file:border-gray-200 file:bg-white file:px-3 file:py-1 file:text-sm hover:file:bg-gray-100"
              />
            </label>
          )}

          {mode === "pictures" || mode === "history" ? null : (
            <>
              <label className="block text-sm text-gray-600">
                Category
                <select
                  name="category"
                  value={selected}
                  onChange={(event) => setChoice(event.target.value)}
                  className={`${FIELD} mt-1`}
                >
                  {mode === "files" ? (
                    <option value={CATEGORY_FROM_FILE}>
                      Use each file&rsquo;s name
                    </option>
                  ) : null}
                  {categories.map((category) => (
                    <option key={category.name} value={category.name}>
                      {category.label}
                    </option>
                  ))}
                  <option value={CATEGORY_NEW}>New category…</option>
                </select>
              </label>
              {selected === CATEGORY_NEW ? (
                <label className="block text-sm text-gray-600">
                  New category name
                  <input
                    type="text"
                    name="newCategory"
                    required
                    maxLength={200}
                    placeholder="For example: Finance"
                    className={`${FIELD} mt-1`}
                  />
                </label>
              ) : null}

              <p className="text-xs text-gray-400">
                Rough notes are fine: headings and lines like &ldquo;Chapter 5:
                Title&rdquo; start a new card, and long sections are split into
                parts.
              </p>
              <button
                type="submit"
                disabled={pending}
                className="rounded-full bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60"
              >
                {pending ? "Adding…" : "Add notes"}
              </button>
              {state ? (
                <p
                  role="status"
                  className={`text-sm ${state.ok ? "text-emerald-700" : "text-rose-700"}`}
                >
                  {state.message}
                </p>
              ) : null}
            </>
          )}
        </form>
        {mode === "pictures" ? <PictureForms categories={categories} /> : null}
        {mode === "history" ? <NotesHistoryPanel /> : null}
      </div>
    </details>
  );
}

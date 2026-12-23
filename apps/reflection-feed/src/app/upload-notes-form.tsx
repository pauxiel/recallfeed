"use client";

import { useActionState } from "react";
import type { ReactNode } from "react";
import type { UploadNotesState } from "../import-notes";
import { uploadNotes } from "./actions";

/**
 * The upload form: pick up to five Markdown files and add their notes to the feed. Each `## Title`
 * section in a file becomes a card. It stays folded until opened, and the result, or what went wrong,
 * is shown under the button.
 */
export function UploadNotesForm(): ReactNode {
  const [state, formAction, pending] = useActionState<UploadNotesState, FormData>(uploadNotes, null);

  return (
    <details className="group rounded-md border border-gray-200 bg-gray-50" open={state !== null}>
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 font-medium select-none">
        Upload notes
        <span className="text-sm font-normal text-gray-400 group-open:hidden">.md files</span>
      </summary>
      <form action={formAction} className="space-y-3 border-t border-gray-200 px-4 py-4">
        <label className="block text-sm text-gray-600">
          Choose up to 5 note files (.md or .txt). Rough notes are fine: headings and lines like
          &ldquo;Chapter 5: Title&rdquo; start a new card, and long sections are split into parts.
          <input
            type="file"
            name="files"
            accept=".md,.markdown,.txt,text/markdown,text/plain"
            multiple
            required
            className="mt-2 block w-full text-sm file:mr-3 file:rounded-full file:border file:border-gray-200 file:bg-white file:px-3 file:py-1 file:text-sm hover:file:bg-gray-100"
          />
        </label>
        <button
          type="submit"
          disabled={pending}
          className="rounded-full bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60"
        >
          {pending ? "Uploading…" : "Upload notes"}
        </button>
        {state ? (
          <p role="status" className={`text-sm ${state.ok ? "text-emerald-700" : "text-rose-700"}`}>
            {state.message}
          </p>
        ) : null}
      </form>
    </details>
  );
}

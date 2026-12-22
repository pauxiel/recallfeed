"use client";

import { useActionState } from "react";
import type { ReactNode } from "react";
import type { UploadNotesState } from "../import-notes";
import { uploadNotes } from "./actions";

/**
 * The upload form: pick up to five Markdown files and add their notes to the feed. Each `## Title`
 * section in a file becomes a card. The result, or what went wrong, is shown under the button.
 */
export function UploadNotesForm(): ReactNode {
  const [state, formAction, pending] = useActionState<UploadNotesState, FormData>(uploadNotes, null);

  return (
    <form
      action={formAction}
      style={{ border: "1px dashed #bbb", borderRadius: 8, padding: "1rem", marginBottom: "1.5rem" }}
    >
      <label style={{ display: "block", marginBottom: "0.5rem" }}>
        Add notes: choose Markdown files, where each <code>## Title</code> becomes one card.
        <br />
        <input
          type="file"
          name="files"
          accept=".md,.markdown,.txt,text/markdown,text/plain"
          multiple
          required
          style={{ marginTop: "0.5rem" }}
        />
      </label>
      <button type="submit" disabled={pending}>
        {pending ? "Uploading…" : "Upload notes"}
      </button>
      {state ? (
        <p role="status" style={{ marginBottom: 0, color: state.ok ? "#2f6b3a" : "#a33a2a" }}>
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

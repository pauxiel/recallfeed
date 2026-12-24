"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { deleteCategory, loadNotesHistory } from "./actions";
import type { NotesHistory } from "./actions";
import { usePictureSession } from "./picture-session";

const QUIET = "rounded-full border border-gray-200 px-3 py-1 text-sm text-gray-600 hover:bg-gray-100 disabled:opacity-60";

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

function cards(count: number): string {
  return `${count} ${count === 1 ? "card" : "cards"}`;
}

/**
 * The History tab: each category with its cards and dates, and a log of uploads, pastes and deleted
 * categories. A category can be deleted from here after a confirm. Photo history is the photo library
 * in the Pictures tab.
 */
export function NotesHistoryPanel(): ReactNode {
  const { applyLinks } = usePictureSession();
  const router = useRouter();
  const [history, setHistory] = useState<NotesHistory | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setHistory(await loadNotesHistory());
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onDelete = async (id: string): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await deleteCategory(id);
      setNotice({ ok: result.ok, message: result.message });
      if (result.ok) {
        applyLinks(result.links);
        setConfirming(null);
        // Re-reads the page on the server so the tags and the feed drop the category. The feed gets a new
        // shuffle; this panel stays open with its message.
        router.refresh();
      }
      await load();
    } catch {
      setNotice({ ok: false, message: "Could not delete the category. Try again." });
    } finally {
      setBusy(false);
    }
  };

  if (failed) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-rose-700">Could not load the history.</p>
        <button type="button" onClick={() => void load()} className={QUIET}>
          Try again
        </button>
      </div>
    );
  }
  if (history === null) {
    return <p className="text-sm text-gray-500">Loading the history…</p>;
  }

  return (
    <div className="space-y-6">
      <section aria-label="Categories" className="space-y-2">
        <h3 className="text-sm font-medium">Categories</h3>
        {notice ? (
          <p role="status" className={`text-sm ${notice.ok ? "text-emerald-700" : "text-rose-700"}`}>
            {notice.message}
          </p>
        ) : null}
        {history.categories.length === 0 ? (
          <p className="text-sm text-gray-500">No categories yet.</p>
        ) : (
          <ul className="space-y-2">
            {history.categories.map((category) => (
              <li key={category.id} className="rounded-md border border-gray-200 bg-white p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{category.label}</p>
                    <p className="text-xs text-gray-500">
                      {cards(category.cards)} · added {when(category.addedAt)}
                      {category.lastAddedAt ? ` · last added to ${when(category.lastAddedAt)}` : ""}
                    </p>
                  </div>
                  {confirming === category.id ? null : (
                    <button type="button" disabled={busy} onClick={() => setConfirming(category.id)} className={QUIET}>
                      Delete
                    </button>
                  )}
                </div>
                {confirming === category.id ? (
                  <div role="alertdialog" aria-label={`Delete ${category.label}`} className="mt-3 space-y-2 rounded-md border border-rose-200 bg-rose-50 p-3">
                    <p className="text-sm text-rose-900">
                      Delete {category.label} and all {cards(category.cards)} in it? Their review counts go too. Pictures stay in
                      the library. This cannot be undone.
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onDelete(category.id)}
                        className="rounded-full bg-rose-700 px-3 py-1 text-sm text-white hover:bg-rose-800 disabled:opacity-60"
                      >
                        {busy ? "Deleting…" : `Delete ${category.label}`}
                      </button>
                      <button type="button" disabled={busy} onClick={() => setConfirming(null)} className={QUIET}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Uploads" className="space-y-2">
        <h3 className="text-sm font-medium">Uploads</h3>
        <p className="text-xs text-gray-400">
          Files and pasted notes you added, and categories you deleted, newest first. Photo history is the photo library in
          the Pictures tab.
        </p>
        {history.entries.length === 0 ? (
          <p className="text-sm text-gray-500">Nothing yet. New uploads will be listed here.</p>
        ) : (
          <ul className="divide-y divide-gray-200 rounded-md border border-gray-200 bg-white">
            {history.entries.map((entry, index) => (
              <li key={`${entry.at}-${index}`} className="px-3 py-2 text-sm">
                <p className="text-gray-800">
                  {entry.action === "deleted"
                    ? `Deleted ${entry.label} (${cards(entry.cards)})`
                    : `${entry.file ?? "Pasted notes"} → ${entry.label}: ${entry.cards > 0 ? `${cards(entry.cards)} added` : "no new cards"}`}
                </p>
                <p className="text-xs text-gray-400">{when(entry.at)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

import { getNotesBySourceId, getSourceById } from "@recallfeed/database";
import type { ReactNode } from "react";
import { attachPictures, buildFeedBatch, listSearchableCards, newSeed } from "../feed-mix";
import type { Category, FeedSources } from "../feed-mix";
import { requestFeed } from "../feed";
import { loadPictures } from "../picture-store";
import { MAX_SEARCH_LENGTH, cardName } from "../search";
import { CategoryIcon } from "./category-icon";
import { InfiniteFeed } from "./infinite-feed";
import { PictureSession } from "./picture-session";
import { UploadNotesForm } from "./upload-notes-form";

// Every request reads the owner's live feed; nothing is prerendered or cached.
export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

function Logo(): ReactNode {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className="h-7 w-7">
      <circle cx="12" cy="16" r="9" className="fill-indigo-500/80" />
      <circle cx="20" cy="16" r="9" className="fill-amber-400/80" />
    </svg>
  );
}

function ShuffleIcon(): ReactNode {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
      <path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PlusIcon(): ReactNode {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
      <path d="M12 5v14M5 12h14" strokeLinecap="round" />
    </svg>
  );
}

/** The link for a tab, keeping the keyword so search stays on whichever tab is open. */
function pageHref(name: string | null, query: string): string {
  const params = new URLSearchParams();
  if (name !== null) {
    params.set("category", name);
  }
  if (query !== "") {
    params.set("q", query);
  }
  const text = params.toString();
  return text === "" ? "/" : `/?${text}`;
}

const TAG = "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-sm whitespace-nowrap";
const TAG_ON = `${TAG} border-gray-900 bg-gray-900 text-white`;
const TAG_OFF = `${TAG} border-gray-200 bg-gray-50 text-gray-600 hover:bg-gray-100`;
const NAV_ITEM = "flex items-center gap-3 rounded-md px-2 py-3 hover:bg-gray-200";

function CategoryTags({ categories, active, query }: { categories: Category[]; active: string | null; query: string }): ReactNode {
  return (
    <nav aria-label="Categories" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-8 sm:px-8">
      <a href={pageHref(null, query)} className={active === null ? TAG_ON : TAG_OFF} aria-current={active === null ? "page" : undefined}>
        All
      </a>
      {categories.map((category) => (
        <a
          key={category.name}
          href={pageHref(category.name, query)}
          className={active === category.name ? TAG_ON : TAG_OFF}
          aria-current={active === category.name ? "page" : undefined}
        >
          <CategoryIcon name={category.label} className="h-4 w-4" />
          {category.label}
        </a>
      ))}
    </nav>
  );
}

/** Search for the tab that is open. Submitting keeps that tab. */
function NoteSearch({ category, query, label }: { category: string | null; query: string; label: string }): ReactNode {
  return (
    <form action="/" method="get" role="search" className="flex flex-wrap items-center gap-2">
      {category !== null ? <input type="hidden" name="category" value={category} /> : null}
      <label className="sr-only" htmlFor="note-search">
        Search notes
      </label>
      <input
        id="note-search"
        type="search"
        name="q"
        defaultValue={query}
        placeholder={category === null ? "Search all notes" : `Search ${label}`}
        maxLength={MAX_SEARCH_LENGTH}
        className="min-w-0 flex-1 rounded-full border border-gray-200 bg-gray-50 px-4 py-2 text-sm"
      />
      <button type="submit" className="rounded-full bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700">
        Search
      </button>
      {query !== "" ? (
        <a href={pageHref(category, "")} className="rounded-full border border-gray-200 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100">
          Clear
        </a>
      ) : null}
    </form>
  );
}

/**
 * The feed: a fresh random order of the owner's cards on every visit, optionally one category only,
 * 16 at a time with more loading while scrolling. Read on the server straight from the shared feed
 * engine (no HTTP call to the API). The Worker wrapper has already verified the owner; the identity
 * shown is the one it handed on.
 */
export default async function FeedPage({ searchParams }: PageProps): Promise<ReactNode> {
  const params = await searchParams;
  const requested = typeof params.category === "string" && params.category !== "" ? params.category : null;
  const query = typeof params.q === "string" ? params.q.trim().slice(0, MAX_SEARCH_LENGTH) : "";
  const { env, ownerEmail, engine, db } = await requestFeed();
  const picturesPromise = loadPictures(env.IMAGES);
  const seed = newSeed();
  const sources: FeedSources = {
    listFeedItems: (options) => engine.listFeedItems(options),
    getSource: (id) => getSourceById(db, id),
    getNotes: (sourceId) => getNotesBySourceId(db, sourceId),
  };
  let batch = await buildFeedBatch(sources, { category: requested, seed, offset: 0, query });
  // A category with no cards left (renamed or emptied) falls back to everything. A search with no
  // matches does not: the category is still one of the tags.
  const requestedKnown = requested !== null && batch.categories.some((item) => item.name === requested);
  const category = requested !== null && !requestedKnown && batch.categories.length > 0 ? null : requested;
  if (category !== requested) {
    batch = await buildFeedBatch(sources, { category: null, seed, offset: 0, query });
  }
  const stored = await picturesPromise;
  const cards = attachPictures(batch.cards, stored.pictures);
  const linkedIds = new Set(stored.pictures.flatMap((picture) => picture.cardIds));
  const names: Record<string, string> = {};
  if (linkedIds.size > 0) {
    for (const note of await listSearchableCards(sources)) {
      if (linkedIds.has(note.id)) {
        names[note.id] = cardName({ noteTitle: note.noteTitle, content: note.content }, note.categoryLabel);
      }
    }
  }
  const shuffleHref = pageHref(category, query);
  const activeLabel = category === null ? "All" : (batch.categories.find((item) => item.name === category)?.label ?? "this tab");

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-white/90 px-4 py-3 backdrop-blur sm:px-6">
        <a href="/" className="flex items-center gap-2">
          <Logo />
          <span className="text-lg font-semibold tracking-tight">ReflectionFeed</span>
        </a>
        <div className="flex items-center gap-2">
          <span className="hidden max-w-[16rem] truncate rounded-full border border-gray-200 bg-gray-50 px-3 py-1 text-sm text-gray-500 sm:block">
            {ownerEmail ?? "unknown"}
          </span>
          <a
            href={shuffleHref}
            className="flex items-center gap-1 rounded-full border border-gray-200 px-3 py-1 text-sm text-gray-600 hover:bg-gray-100 lg:hidden"
          >
            <ShuffleIcon />
            Shuffle
          </a>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-5xl flex-1">
        <aside className="hidden w-60 shrink-0 flex-col bg-gray-100 px-6 py-10 font-medium lg:flex">
          <p className="mb-4 px-2 text-sm text-gray-500">Menu</p>
          <nav className="space-y-2">
            <a href={shuffleHref} className={NAV_ITEM}>
              <ShuffleIcon />
              Shuffle
            </a>
            <a href="#add-notes" className={NAV_ITEM}>
              <PlusIcon />
              Add notes
            </a>
          </nav>
          <div className="mt-6 border-b border-gray-300" />
          <p className="mt-6 px-2 text-sm font-normal text-gray-500">
            Each visit shows your notes in a new random order. Pick a category above the feed to see only that one. Search stays on the tab that is open.
          </p>
        </aside>

        <main className="min-w-0 flex-1 lg:border-r lg:border-gray-200">
          <PictureSession initialLibrary={stored.pictures.map((picture) => ({ key: picture.key, cardIds: picture.cardIds }))} initialNames={names}>
            <section id="add-notes" className="space-y-4 border-b border-gray-200 px-4 py-4 sm:px-8">
              {batch.categories.length > 0 ? <CategoryTags categories={batch.categories} active={category} query={query} /> : null}
              <NoteSearch category={category} query={query} label={activeLabel} />
              <UploadNotesForm categories={batch.categories} />
            </section>
            {batch.total === 0 ? (
              <div className="px-4 py-16 text-center sm:px-8">
                {query !== "" ? (
                  <>
                    <p className="text-lg font-semibold">No notes match</p>
                    <p className="mt-1 text-gray-500">
                      Nothing in {activeLabel === "All" ? "all notes" : activeLabel} matches “{query}”.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-lg font-semibold">Your feed is empty</p>
                    <p className="mt-1 text-gray-500">Add some notes to start.</p>
                  </>
                )}
              </div>
            ) : (
              <>
                {query !== "" ? (
                  <p className="px-4 pt-4 text-sm text-gray-500 sm:px-8">
                    {batch.total} {batch.total === 1 ? "note matches" : "notes match"} “{query}” in{" "}
                    {activeLabel === "All" ? "all notes" : activeLabel}.
                  </p>
                ) : null}
                <InfiniteFeed
                  key={`${category ?? ""}:${seed}:${query}`}
                  initialCards={cards}
                  total={batch.total}
                  seed={seed}
                  category={category}
                  query={query}
                  shuffleHref={shuffleHref}
                />
              </>
            )}
          </PictureSession>
        </main>
      </div>
    </div>
  );
}

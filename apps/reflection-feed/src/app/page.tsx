import { getNotesBySourceId, getSourceById } from "@recallfeed/database";
import type { ReactNode } from "react";
import { attachPictures, buildFeedBatch, newSeed } from "../feed-mix";
import type { Category } from "../feed-mix";
import { requestFeed } from "../feed";
import { loadPictures } from "../picture-store";
import { CategoryIcon } from "./category-icon";
import { InfiniteFeed } from "./infinite-feed";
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

/** The link for a category tag: `/` for all, `/?category=<name>` for one. */
function categoryHref(name: string | null): string {
  return name === null ? "/" : `/?category=${encodeURIComponent(name)}`;
}

const TAG = "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-sm whitespace-nowrap";
const TAG_ON = `${TAG} border-gray-900 bg-gray-900 text-white`;
const TAG_OFF = `${TAG} border-gray-200 bg-gray-50 text-gray-600 hover:bg-gray-100`;
const NAV_ITEM = "flex items-center gap-3 rounded-md px-2 py-3 hover:bg-gray-200";

function CategoryTags({ categories, active }: { categories: Category[]; active: string | null }): ReactNode {
  return (
    <nav aria-label="Categories" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-8 sm:px-8">
      <a href={categoryHref(null)} className={active === null ? TAG_ON : TAG_OFF} aria-current={active === null ? "page" : undefined}>
        All
      </a>
      {categories.map((category) => (
        <a
          key={category.name}
          href={categoryHref(category.name)}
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

/**
 * The feed: a fresh random order of the owner's cards on every visit, optionally one category only,
 * 16 at a time with more loading while scrolling. Read on the server straight from the shared feed
 * engine (no HTTP call to the API). The Worker wrapper has already verified the owner; the identity
 * shown is the one it handed on.
 */
export default async function FeedPage({ searchParams }: PageProps): Promise<ReactNode> {
  const params = await searchParams;
  const requested = typeof params.category === "string" && params.category !== "" ? params.category : null;
  const { env, ownerEmail, engine, db } = await requestFeed();
  const picturesPromise = loadPictures(env.IMAGES);
  const seed = newSeed();
  const sources = {
    listFeedItems: (options: { isPublicRequest: boolean; limit: number; cursor?: string }) => engine.listFeedItems(options),
    getSource: (id: string) => getSourceById(db, id),
    getNotes: (sourceId: string) => getNotesBySourceId(db, sourceId),
  };
  let batch = await buildFeedBatch(sources, { category: requested, seed, offset: 0 });
  // A category with no cards left (renamed or emptied) falls back to everything.
  const category = requested !== null && batch.total === 0 && batch.categories.length > 0 ? null : requested;
  if (category !== requested) {
    batch = await buildFeedBatch(sources, { category: null, seed, offset: 0 });
  }
  const stored = await picturesPromise;
  const cards = attachPictures(batch.cards, stored.pictures, stored.settings);
  const shuffleHref = categoryHref(category);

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
            Each visit shows your notes in a new random order. Pick a category above the feed to see only that one.
          </p>
        </aside>

        <main className="min-w-0 flex-1 lg:border-r lg:border-gray-200">
          <section id="add-notes" className="space-y-4 border-b border-gray-200 px-4 py-4 sm:px-8">
            {batch.categories.length > 0 ? <CategoryTags categories={batch.categories} active={category} /> : null}
            <UploadNotesForm categories={batch.categories} />
          </section>
          {batch.total === 0 ? (
            <div className="px-4 py-16 text-center sm:px-8">
              <p className="text-lg font-semibold">Your feed is empty</p>
              <p className="mt-1 text-gray-500">Add some notes to start.</p>
            </div>
          ) : (
            <InfiniteFeed
              key={`${category ?? ""}:${seed}`}
              initialCards={cards}
              total={batch.total}
              seed={seed}
              category={category}
              shuffleHref={shuffleHref}
            />
          )}
        </main>
      </div>
    </div>
  );
}

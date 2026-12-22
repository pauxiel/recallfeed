import { getNotesBySourceId, getSourceById } from "@recallfeed/database";
import type { ReactNode } from "react";
import { labelCards, pickMix } from "../feed-mix";
import { requestFeed } from "../feed";
import { FeedCard } from "./feed-card";
import { UploadNotesForm } from "./upload-notes-form";

// Every request reads the owner's live feed; nothing is prerendered or cached.
export const dynamic = "force-dynamic";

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

function FeedIcon(): ReactNode {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
      <path d="M4 6h16M4 12h16M4 18h10" strokeLinecap="round" />
    </svg>
  );
}

function UploadIcon(): ReactNode {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
      <path d="M12 16V4m0 0-5 5m5-5 5 5M4 20h16" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const NAV_ITEM = "flex items-center gap-3 rounded-md px-2 py-3 hover:bg-gray-200";

/**
 * The feed: a fresh random mix of the owner's cards on every visit, read on the server straight from
 * the shared feed engine (no HTTP call to the API). Each card shows its file and the heading it came
 * from. The Worker wrapper has already verified the owner; the identity shown is the one it handed on.
 */
export default async function FeedPage(): Promise<ReactNode> {
  const { ownerEmail, engine, db } = await requestFeed();
  const cards = await labelCards(await pickMix(engine), {
    getSource: (id) => getSourceById(db, id),
    getNotes: (sourceId) => getNotesBySourceId(db, sourceId),
  });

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
            href="/"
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
            <a href="/" className={NAV_ITEM}>
              <FeedIcon />
              Feed
            </a>
            <a href="#upload" className={NAV_ITEM}>
              <UploadIcon />
              Upload notes
            </a>
            <a href="/" className={NAV_ITEM}>
              <ShuffleIcon />
              Shuffle
            </a>
          </nav>
          <div className="mt-6 border-b border-gray-300" />
          <p className="mt-6 px-2 text-sm font-normal text-gray-500">
            Each visit shows a new random mix of your notes. <em>Mark reviewed</em> keeps count of how often you have read a card.
          </p>
        </aside>

        <main className="min-w-0 flex-1 lg:border-r lg:border-gray-200">
          <section id="upload" className="border-b border-gray-200 px-4 py-4 sm:px-8">
            <UploadNotesForm />
          </section>
          {cards.length === 0 ? (
            <div className="px-4 py-16 text-center sm:px-8">
              <p className="text-lg font-semibold">Your feed is empty</p>
              <p className="mt-1 text-gray-500">Upload some notes to start.</p>
            </div>
          ) : (
            cards.map((card) => <FeedCard key={card.id} card={card} />)
          )}
          {cards.length > 0 ? (
            <div className="px-4 py-8 text-center sm:px-8">
              <a
                href="/"
                className="inline-flex items-center gap-2 rounded-full border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:bg-gray-100"
              >
                <ShuffleIcon />
                Show me a new mix
              </a>
            </div>
          ) : null}
        </main>
      </div>
    </div>
  );
}

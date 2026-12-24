# ReflectionFeed

The private RecallFeed demo: a feed of sermon notes, book highlights and personal reflections that only its
owner can open. It is deployed behind a login, so it is not publicly viewable. This README and the code are
what the repository shows of it.

It runs on the same shared packages as DevRecall. Only the frontend (Next.js App Router), the visibility
(`private`), the default card types and strategy, and the sample content differ. DevRecall is the public
counterpart, in [`../dev-recall`](../dev-recall/README.md).

## Parts

| Part | What it is |
|---|---|
| `src/app/` | The Next.js app: one page with category tags, an *Add notes* box, and the feed in a fresh random order on every visit, 16 cards at a time with more loading while scrolling. Each card shows its category icon, category and heading, and a *Mark reviewed* button that updates the count in place. Styled with Tailwind CSS and the Outfit typeface. Server code reads and imports through the shared feed engine, not over HTTP. |
| `src/note-history.ts` | The notes history log (uploads, pastes and deleted categories) kept in the picture bucket. |
| `src/note-edits.ts`, `src/feed-changes.ts` | Editing and deleting a note from its card's ⋯ menu, and updating the feed in place afterwards. |
| `src/feed-mix.ts`, `src/search.ts` | Builds each batch: up to 10 pages of 50 visible cards, filtered to the open tab and to a keyword in the note text or heading, shuffled with the visit's seed so later batches continue the same order, and labelled with category and note heading. |
| `src/pictures.ts`, `src/picture-store.ts`, `src/picture-uploads.ts` | Card pictures: key naming, explicit card links stored on the picture object in R2, the photo library, saving uploads, and making AI pictures. |
| `scripts/import-pictures.ts` | Uploads pictures from your computer in bulk (shrinks them with macOS `sips` first). |
| `src/category-icons.ts` | Picks a built-in icon from words in a category's name (book, cross, leaf, coin, heart, sun, bulb, or a notebook). |
| `src/arrange-notes.ts` | Arranges rough notes into card-sized sections before import: chapter lines become headings, long sections are split into parts, bullets and numbering are tidied. |
| `src/import-notes.ts` | The upload logic: up to 5 Markdown files at a time, one source per file, using the card types in `DEFAULT_CARD_TYPES`. |
| `worker.ts` | The production entry point. It checks who is asking, then sends `/api/*` to the shared API (`@recallfeed/api`) and everything else to Next.js. |
| `src/dispatch.ts` | The routing and owner check behind `worker.ts`. |
| `wrangler.jsonc` | The Worker for this deployment: the shared API's variables, plus the Next.js assets. |
| `worker.local.ts`, `wrangler.local.jsonc` | A local-only entry point for development. Never deployed. |
| `scripts/seed.ts`, `seed/` | Imports the sample Markdown straight into the database. |

## How access is controlled

- **Cloudflare Access** protects the Worker. A visitor who is not signed in is redirected to the login page
  before any app code runs.
- **The Worker checks the token itself.** Cloudflare does not pass `ctx.access` to a Worker that uses Static
  Assets, and OpenNext always does. So `worker.ts` verifies the Access token (`@recallfeed/api/access`) and
  accepts only the email in `OWNER_EMAIL`. Anything else gets a refusal and nothing else runs.
- **Fail closed.** Until `DATABASE_URL`, `OWNER_EMAIL`, `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are all set, every
  request gets a generic 500.
- **`FEED_VISIBILITY=private`.** Every route of the shared API also requires the owner.
- **Same origin.** The page and the API share one address, so no cross-site cookies or CORS are involved.

## What differs from DevRecall

| Setting | ReflectionFeed | DevRecall |
|---|---|---|
| `FEED_VISIBILITY` | `private` | `public` |
| `APP_NAME` | `ReflectionFeed` | `DevRecall` |
| `DEFAULT_CARD_TYPES` | `original,highlight,reflection_prompt` | `original,summary,code_snippet` |
| `DEFAULT_RESURFACING_STRATEGY` | `importance` | `recency` |
| Frontend | Next.js, deployed with OpenNext | React + Vite, on Cloudflare Pages |
| Database | its own Neon database | its own Neon database |

Nothing in `packages/` knows about either app. See [`wrangler.jsonc`](wrangler.jsonc) for this app's values.

## Adding notes

Open **Add notes** at the top of the page. Either paste or type notes, or pick up to 5 note files (`.md`,
`.markdown` or `.txt`, up to 100 KB each). Then choose a category: an existing one, a new one, or (for files) each
file's own name. Rough notes are fine. Before importing, the app arranges the notes into cards:

- Existing `#` and `##` headings start a card, and so do plain lines that are only a chapter marker, such as
  `Chapter 5- Brainwashing:`, `Lesson 3 Faith` or `Day 2: Rest`, or a section word such as `Preface:`.
- A section longer than about one phone screen (1,200 characters) is split into "(part 1 of 3)" cards, at blank
  lines or sentence ends.
- Bullets become "•", numbered points become "(1)", and `*italic*` marks are removed. Bold text, which also makes
  a highlight card, and code blocks are kept.

The category is the label on each card and a tag at the top of the feed; tapping a tag shows only that
category. Search matches the note text and the small heading, and it stays on the tab that is open.
All searches every note.
A file's own name is used without its extension. Arranging is stable, so uploading the
same file again adds no duplicate cards. The upload runs as the signed-in owner, with the same owner check as
*Mark reviewed*.

## Editing and deleting notes

Each card has a ⋯ menu with **Edit note** and **Delete note**. Both act on the note the card came from, so a
highlight card edits or deletes its whole note.

- **Edit** opens the heading and the full note text. Saving imports the new text into the same category, then
  deletes the old note. The edited note therefore starts again at "Reviewed 0 times". Changing only the heading
  keeps the note and its count. A note longer than about 1,200 characters is split into parts, like an upload. If
  the import fails, the old note is left as it was. A picture on the old card moves to the new card.
- **Delete** asks for confirmation, then removes the note, every card made from it, and their review history. This
  cannot be undone. Its picture stays in the photo library under "No card picked yet".

Note text is never changed in place, which keeps the shared schema's rule that imported content is immutable.

## History

**Add notes or pictures → History** lists every category with its card count, when it was added, and when notes
were last added to it. **Delete** on a category asks for confirmation, then removes the category with every note,
card and review in it. Pictures on those cards stay in the photo library. This is also the way to remove the old
sample categories.

Under the categories is a log of uploads, pastes and deleted categories, newest first (the latest 200). It is kept
as `history/notes.json` in the picture bucket and holds only file names, category names, card counts and times,
never note text. It starts with the first upload after this feature was deployed. Photo history is the photo
library in the Pictures tab.

## Pictures

Pictures sit in a private R2 bucket, `reflection-feed-images` (create it once with
`npx wrangler r2 bucket create reflection-feed-images`). They are only reachable through the signed-in site.

- **Adding them:** open **Add notes or pictures → Pictures**.
  Pick up to 5 pictures.
  The browser shrinks them first.
  They land in the photo library with no card picked.
  From a Mac, `pnpm pictures:import` uploads files into that same bucket (see the comment at the top of `scripts/import-pictures.ts`).
  Those files also stay in the library until a card is chosen.
- **Which card shows which picture:** only a card that was chosen.
  One picture on a card, and one picture on at most two cards.
  A third card is refused, and the message names the cards that already have it.
  Removing a picture from a card leaves the file in the library.
  Deleting it from the library, after a confirm, removes the file and every link.
  The links live on the picture object, so there is no separate picture database to clean.
- **The library:** a picture with no card picked is labelled **No card picked yet**.
  After adding a picture, a box searches every note by keyword and shows the category on each result.
  On a card, add, replace, or remove its picture.
  Category-wide pictures, and heading pictures that used to cover more than two cards, no longer appear on their own.
- **AI pictures:** **Make AI pictures** asks Workers AI for 3 calm, painted scenes that suit the category, with no people or words.
  They go to the library.
  They do not appear on cards until one is chosen.

## Local preview

```sh
# 1. A local database, migrated (see docs/setup.md, "Local preview (ReflectionFeed)").
# 2. Put DATABASE_URL and OWNER_EMAIL in apps/reflection-feed/.dev.vars (git-ignored), then:
pnpm --filter reflection-feed preview:local     # http://127.0.0.1:8787
```

The local entry acts as the owner, for requests to localhost only, because Cloudflare Access does not exist
on your machine. It refuses any other host, so a mistaken deployment of it would not open the feed.

To load the sample content into a database you own:

```sh
DATABASE_URL=<your database> pnpm --filter reflection-feed seed
```

The seed is safe to repeat: it only adds cards that are missing.

## Deploy

The steps are in [`docs/setup.md`](../../docs/setup.md#deploy-reflectionfeed-private-nextjs-cloudflare-access):
a Neon database, `wrangler secret put` for the four secrets above, and Cloudflare Access on the Worker.
Secrets are never stored in `wrangler.jsonc` or in the browser bundle.

## Why `deploy` calls Wrangler directly

`pnpm run deploy` builds with OpenNext, then runs `wrangler deploy` itself. OpenNext's own `deploy` command first starts
a platform proxy for every binding, and the Workers AI binding is remote-only, so the proxy tries to reach the
deployed Worker. That Worker sits behind Cloudflare Access, so the proxy is refused and the deploy fails before it
uploads anything. This app uses no OpenNext incremental cache and no skew protection, so OpenNext's deploy would
only have run `wrangler deploy` anyway. `OPEN_NEXT_DEPLOY=true` stops Wrangler from handing the deploy back to OpenNext.

## Known limits

- `reflection_prompt` cards need AI enrichment, which is not built yet, so imports create `original` and
  `highlight` cards only.
- The feed reads up to 500 visible cards per visit. Once every card has been shown it says "You're all caught up"
  and offers a new shuffle instead of scrolling forever.
- Only the owner can use it. There are no other accounts.

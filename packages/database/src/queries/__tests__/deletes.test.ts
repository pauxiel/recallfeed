import { describe, expect, it } from "vitest";
import { getFeedItemById, insertFeedItem, listFeedItemsByNote } from "../feed-items";
import { deleteNote, getNoteById, getNotesBySourceId, upsertNotes } from "../notes";
import { insertReviewEvent, listReviewEventsByFeedItem } from "../review-events";
import { deleteSource, getSourceById, listSources, upsertSource } from "../sources";
import { DATABASE_TEST_TIMEOUT_MS, databaseUrl, makeNote, testDb, uniqueName } from "./helpers";

describe.skipIf(databaseUrl === "")("note and source deletes (real PostgreSQL through the proxy)", { timeout: DATABASE_TEST_TIMEOUT_MS }, () => {
  /** A source with two notes, each with an original card that has one review event. */
  async function seed() {
    const db = testDb();
    const source = await upsertSource(db, { name: uniqueName("deletes"), type: "markdown" });
    const stored = await upsertNotes(db, source.id, [
      await makeNote(source.id, `${source.name} first`, { title: "First" }),
      await makeNote(source.id, `${source.name} second`, { title: "Second" }),
    ]);
    const notes = stored.map((entry) => entry.note);
    const cards = [];
    for (const note of notes) {
      const card = await insertFeedItem(db, {
        noteId: note.id,
        sourceId: source.id,
        cardType: "original",
        content: note.content,
        isAiGenerated: false,
      });
      if (card === null) {
        throw new Error("card was not created");
      }
      await insertReviewEvent(db, { feedItemId: card.id, action: "reviewed" });
      cards.push(card);
    }
    return { db, source, notes, cards };
  }

  it("getNoteById reads a note, and returns null for unknown or malformed ids", async () => {
    const { db, notes } = await seed();
    const first = notes[0]!;
    expect((await getNoteById(db, first.id))?.content).toBe(first.content);
    expect(await getNoteById(db, crypto.randomUUID())).toBeNull();
    expect(await getNoteById(db, "not-a-uuid")).toBeNull();
  });

  it("listFeedItemsByNote lists only that note's cards, and nothing for a malformed id", async () => {
    const { db, notes, cards } = await seed();
    const first = notes[0]!;
    const highlight = await insertFeedItem(db, {
      noteId: first.id,
      sourceId: first.sourceId,
      cardType: "highlight",
      content: "a line",
      isAiGenerated: false,
    });
    expect((await listFeedItemsByNote(db, first.id)).map((card) => card.id)).toEqual([cards[0]!.id, highlight!.id]);
    expect(await listFeedItemsByNote(db, "nope")).toEqual([]);
    expect(await listFeedItemsByNote(db, crypto.randomUUID())).toEqual([]);
  });

  it("deleteNote removes the note, its cards and their review events, and nothing else", async () => {
    const { db, source, notes, cards } = await seed();
    const [first, second] = notes;
    const [firstCard, secondCard] = cards;

    const result = await deleteNote(db, first!.id);

    expect(result).toEqual({ deleted: true, feedItemIds: [firstCard!.id] });
    expect(await getNoteById(db, first!.id)).toBeNull();
    expect(await getFeedItemById(db, firstCard!.id, { onlyPublished: false })).toBeNull();
    expect(await listReviewEventsByFeedItem(db, firstCard!.id)).toEqual([]);
    // The other note, its card and its review are untouched.
    expect((await getNotesBySourceId(db, source.id)).map((note) => note.id)).toEqual([second!.id]);
    expect(await getFeedItemById(db, secondCard!.id, { onlyPublished: false })).not.toBeNull();
    expect(await listReviewEventsByFeedItem(db, secondCard!.id)).toHaveLength(1);
    expect(await getSourceById(db, source.id)).not.toBeNull();
  });

  it("deleteNote reports nothing deleted for an unknown, malformed or already-deleted id", async () => {
    const { db, notes } = await seed();
    expect(await deleteNote(db, crypto.randomUUID())).toEqual({ deleted: false, feedItemIds: [] });
    expect(await deleteNote(db, "not-a-uuid")).toEqual({ deleted: false, feedItemIds: [] });
    await deleteNote(db, notes[0]!.id);
    expect(await deleteNote(db, notes[0]!.id)).toEqual({ deleted: false, feedItemIds: [] });
  });

  it("a deleted note can be imported again as a new note", async () => {
    const { db, source, notes } = await seed();
    const first = notes[0]!;
    await deleteNote(db, first.id);
    const [again] = await upsertNotes(db, source.id, [await makeNote(source.id, first.content)]);
    expect(again?.created).toBe(true);
    expect(again?.note.id).not.toBe(first.id);
  });

  it("deleteSource removes the source with every note, card and review event under it", async () => {
    const { db, source, notes, cards } = await seed();
    const other = await seed();

    const result = await deleteSource(db, source.id);

    expect(result.deleted).toBe(true);
    expect([...result.feedItemIds].sort()).toEqual(cards.map((card) => card.id).sort());
    expect(await getSourceById(db, source.id)).toBeNull();
    for (const note of notes) {
      expect(await getNoteById(db, note.id)).toBeNull();
    }
    for (const card of cards) {
      expect(await getFeedItemById(db, card.id, { onlyPublished: false })).toBeNull();
      expect(await listReviewEventsByFeedItem(db, card.id)).toEqual([]);
    }
    // Another source is untouched.
    expect(await getNotesBySourceId(db, other.source.id)).toHaveLength(2);
    expect(await listReviewEventsByFeedItem(db, other.cards[0]!.id)).toHaveLength(1);
  });

  it("deleteSource reports nothing deleted for an unknown or malformed id", async () => {
    const db = testDb();
    expect(await deleteSource(db, crypto.randomUUID())).toEqual({ deleted: false, feedItemIds: [] });
    expect(await deleteSource(db, "nope")).toEqual({ deleted: false, feedItemIds: [] });
  });

  it("deleteSource of a source with no cards returns an empty card list", async () => {
    const db = testDb();
    const source = await upsertSource(db, { name: uniqueName("empty"), type: "markdown" });
    expect(await deleteSource(db, source.id)).toEqual({ deleted: true, feedItemIds: [] });
  });

  it("listSources includes every source, oldest first, and drops a deleted one", async () => {
    const db = testDb();
    const a = await upsertSource(db, { name: uniqueName("list-a"), type: "markdown" });
    const b = await upsertSource(db, { name: uniqueName("list-b"), type: "markdown" });

    const listed = (await listSources(db)).map((source) => source.id);
    expect(listed).toContain(a.id);
    expect(listed.indexOf(a.id)).toBeLessThan(listed.indexOf(b.id));

    await deleteSource(db, a.id);
    expect((await listSources(db)).map((source) => source.id)).not.toContain(a.id);
  });
});

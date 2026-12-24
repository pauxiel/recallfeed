import { describe, expect, it } from "vitest";
import {
  ANYWHERE,
  CARD_LINKS_METADATA,
  MAX_PICTURE_CARDS,
  NO_CARD_PICKED_LABEL,
  cardIdsFromMetadata,
  cardsAlreadyUsingPicture,
  compactName,
  libraryLabel,
  metadataForCardIds,
  parsePictureKey,
  parsePictureSettings,
  pictureContentType,
  pictureForLinkedCard,
  pictureKey,
  planPictureAttach,
  planCardMoves,
  planPictureUnlink,
} from "../pictures";

const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const CARD_A = "11111111-1111-4111-8111-111111111111";
const CARD_B = "22222222-2222-4222-8222-222222222222";
const CARD_C = "33333333-3333-4333-8333-333333333333";

describe("compactName", () => {
  it("makes different spellings of a name match", () => {
    expect(compactName("Watchman Nee")).toBe("watchmannee");
    expect(compactName("watchman-nee")).toBe("watchmannee");
    expect(compactName("Easypeasy notes")).toBe("easypeasynotes");
    expect(compactName("easypeasy-notes")).toBe("easypeasynotes");
    expect(compactName("Café Notes")).toBe("cafenotes");
  });

  it("ignores a (part N of M) ending on headings", () => {
    expect(compactName("word for new season (part 2 of 3)")).toBe("wordfornewseason");
  });
});

describe("pictureKey and parsePictureKey", () => {
  it("round-trips a category, heading and AI picture", () => {
    const key = pictureKey({ category: "Bible study", heading: "word for new season" }, ID, "jpg");
    expect(key).toBe(`pictures/biblestudy/wordfornewseason/${ID}.jpg`);
    expect(parsePictureKey(key ?? "")).toEqual({ key, category: "biblestudy", heading: "wordfornewseason", isAi: false });

    const ai = pictureKey({ category: "Finance", heading: null }, `ai-${ID}`, "png");
    expect(parsePictureKey(ai ?? "")).toMatchObject({ category: "finance", heading: "_", isAi: true });

    const any = pictureKey({ category: null, heading: null }, ID, "webp");
    expect(parsePictureKey(any ?? "")).toMatchObject({ category: ANYWHERE, heading: "_" });
  });

  it("refuses names with no letters or digits", () => {
    expect(pictureKey({ category: "!!!", heading: null }, ID, "jpg")).toBeNull();
    expect(pictureKey({ category: "Finance", heading: "???" }, ID, "jpg")).toBeNull();
  });

  it("treats a blank heading as the whole category", () => {
    expect(pictureKey({ category: "Finance", heading: "   " }, ID, "jpg")).toBe(`pictures/finance/_/${ID}.jpg`);
  });

  it("rejects anything that is not exactly a picture key", () => {
    for (const bad of [
      `settings/pictures.json`,
      `pictures/../settings/x.jpg`,
      `pictures/finance/_/${ID}.svg`,
      `pictures/Finance/_/${ID}.jpg`,
      `pictures/finance/_/short.jpg`,
      `pictures/finance/${ID}.jpg`,
      `/pictures/finance/_/${ID}.jpg`,
      `pictures/finance/_/${ID}.jpg?x=1`,
      "",
    ]) {
      expect(parsePictureKey(bad)).toBeNull();
    }
  });

  it("knows each picture type", () => {
    expect(pictureContentType("a.jpg")).toBe("image/jpeg");
    expect(pictureContentType("a.png")).toBe("image/png");
    expect(pictureContentType("a.webp")).toBe("image/webp");
    expect(pictureContentType("a.gif")).toBe("application/octet-stream");
  });
});

describe("library label", () => {
  it("labels a picture with no card picked", () => {
    expect(NO_CARD_PICKED_LABEL).toBe("No card picked yet");
    expect(libraryLabel([], () => "Budget")).toBe("No card picked yet");
  });

  it("does not guess a label when a picture is already over the two-card cap", () => {
    expect(libraryLabel([CARD_A, CARD_B, CARD_C], () => "Budget")).toBe("No card picked yet");
    expect(MAX_PICTURE_CARDS).toBe(2);
  });

  it("names the cards a picture is on", () => {
    expect(libraryLabel([CARD_A, CARD_B], (id) => (id === CARD_A ? "Word for new season" : "Budget"))).toBe(
      "Word for new season, Budget",
    );
  });
});

describe("picture links", () => {
  const headingKey = `pictures/biblestudy/wordfornewseason/${ID}.jpg`;
  const anywhereKey = `pictures/${ANYWHERE}/_/${ID}.png`;

  it("does not show a picture until that card is attached", () => {
    const unattached = [
      { key: headingKey, cardIds: [] },
      { key: anywhereKey, cardIds: [] },
    ];
    expect(pictureForLinkedCard(CARD_A, unattached)).toBeNull();
    expect(pictureForLinkedCard(CARD_B, unattached)).toBeNull();
    expect(pictureForLinkedCard(CARD_A, [{ key: headingKey, cardIds: [CARD_A] }])).toBe(headingKey);
  });

  it("refuses a third card and names the cards that already have the picture", () => {
    const current = [CARD_A, CARD_B];
    const names = new Map([
      [CARD_A, "Word for new season (Bible study)"],
      [CARD_B, "Budget (Finance)"],
    ]);
    const refused = planPictureAttach(current, CARD_C, names);
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.message).toContain("Word for new season (Bible study)");
      expect(refused.message).toContain("Budget (Finance)");
      expect(refused.cardIds).toEqual(current);
    }
    expect(current).toEqual([CARD_A, CARD_B]);
    expect(cardsAlreadyUsingPicture(["Word for new season (Bible study)", "Budget (Finance)"])).toContain("Word for new season (Bible study)");
  });

  it("keeps an existing card when the same picture is chosen again, and drops only the unlinked one", () => {
    expect(planPictureAttach([CARD_A], CARD_A, new Map()).cardIds).toEqual([CARD_A]);
    expect(planPictureAttach([CARD_A], CARD_B, new Map())).toEqual({ ok: true, cardIds: [CARD_A, CARD_B] });
    expect(planPictureUnlink([CARD_A, CARD_B], CARD_A)).toEqual([CARD_B]);
  });

  it("stores card ids on the picture and ignores anything that is not a card id", () => {
    expect(metadataForCardIds([CARD_A, CARD_B])).toEqual({ [CARD_LINKS_METADATA]: `${CARD_A},${CARD_B}` });
    expect(metadataForCardIds([])).toEqual({});
    expect(cardIdsFromMetadata({ [CARD_LINKS_METADATA]: `${CARD_A}, not-a-card, ${CARD_A}` })).toEqual([CARD_A]);
    expect(cardIdsFromMetadata(undefined)).toEqual([]);
  });
});

describe("parsePictureSettings", () => {
  it("reads only-own categories in compact form, without duplicates", () => {
    expect(parsePictureSettings('{"onlyOwn":["Easypeasy notes","easypeasy-notes",3,""]}')).toEqual({ onlyOwn: ["easypeasynotes"] });
  });

  it("treats a missing or broken file as no settings", () => {
    expect(parsePictureSettings(null)).toEqual({ onlyOwn: [] });
    expect(parsePictureSettings("{not json")).toEqual({ onlyOwn: [] });
    expect(parsePictureSettings('{"onlyOwn":"x"}')).toEqual({ onlyOwn: [] });
    expect(parsePictureSettings("null")).toEqual({ onlyOwn: [] });
  });
});

describe("planCardMoves", () => {
  it("moves a replaced card, drops a deleted one, keeps the rest, and leaves untouched pictures alone", () => {
    const moves = new Map<string, string | null>([
      [CARD_A, CARD_C],
      [CARD_B, null],
    ]);
    expect(planCardMoves([CARD_A, CARD_B], moves)).toEqual([CARD_C]);
    expect(planCardMoves([CARD_B], moves)).toEqual([]);
    expect(planCardMoves([CARD_C], moves)).toBeNull();
    expect(planCardMoves([CARD_A, CARD_C], moves)).toEqual([CARD_C]);
  });
});

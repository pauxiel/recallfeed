import { describe, expect, it } from "vitest";
import {
  ANYWHERE,
  PICTURE_SHARE,
  compactName,
  parsePictureKey,
  parsePictureSettings,
  pictureContentType,
  pictureForCard,
  pictureKey,
} from "../pictures";
import type { Picture } from "../pictures";

const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";

function pic(category: string, heading: string, n: number, ai = false): Picture {
  const id = `${ai ? "ai-" : ""}${String(n).padStart(8, "0")}`;
  return { key: `pictures/${category}/${heading}/${id}.jpg`, category, heading, isAi: ai };
}

/** Card ids that look like real UUIDs. */
function ids(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `${i.toString(16).padStart(8, "0")}-aaaa-4bbb-8ccc-${String(i).padStart(12, "0")}`);
}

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

describe("pictureForCard", () => {
  const noSettings = { onlyOwn: [] };

  it("always shows a picture made for the card's heading", () => {
    const pictures = [pic("biblestudy", "wordfornewseason", 1), pic("biblestudy", "_", 2)];
    for (const id of ids(50)) {
      expect(
        pictureForCard({ id, category: "Bible study", heading: "word for new season (part 3 of 3)" }, pictures, noSettings),
      ).toBe(pictures[0]?.key);
    }
  });

  it("shows a picture on roughly the configured share of other cards, not all", () => {
    const pictures = [pic("finance", "_", 1)];
    const shown = ids(1000).filter((id) => pictureForCard({ id, category: "Finance", heading: "Budget" }, pictures, noSettings));
    expect(shown.length).toBeGreaterThan(PICTURE_SHARE * 10 - 80);
    expect(shown.length).toBeLessThan(PICTURE_SHARE * 10 + 80);
  });

  it("gives a card the same picture every time", () => {
    const pictures = [1, 2, 3, 4].map((n) => pic("finance", "_", n));
    for (const id of ids(30)) {
      const card = { id, category: "Finance", heading: null };
      expect(pictureForCard(card, pictures, noSettings)).toBe(pictureForCard(card, pictures, noSettings));
    }
  });

  it("spreads a category's pictures across its cards", () => {
    const pictures = [1, 2, 3, 4].map((n) => pic("finance", "_", n));
    const used = new Set(ids(200).map((id) => pictureForCard({ id, category: "Finance", heading: null }, pictures, noSettings)));
    expect(used.size).toBe(5);
  });

  it("uses a category's heading pictures and AI pictures for its other cards too", () => {
    const pictures = [pic("finance", "the7babysteps", 1), pic("finance", "_", 2, true)];
    const used = new Set(ids(200).map((id) => pictureForCard({ id, category: "Finance", heading: "Budget" }, pictures, noSettings)));
    expect(used).toEqual(new Set([null, pictures[0]?.key, pictures[1]?.key]));
  });

  it("mixes in pictures for any card, but never another category's", () => {
    const pictures = [pic("finance", "_", 1), pic(ANYWHERE, "_", 2), pic("growth", "_", 3)];
    const used = new Set(ids(300).map((id) => pictureForCard({ id, category: "Finance", heading: null }, pictures, noSettings)));
    expect(used).toEqual(new Set([null, pictures[0]?.key, pictures[1]?.key]));
  });

  it("keeps any-card pictures off categories set to use only their own", () => {
    const pictures = [pic("easypeasynotes", "_", 1), pic(ANYWHERE, "_", 2)];
    const settings = { onlyOwn: ["easypeasynotes"] };
    const used = new Set(
      ids(300).map((id) => pictureForCard({ id, category: "Easypeasy notes", heading: "Chapter 2" }, pictures, settings)),
    );
    expect(used).toEqual(new Set([null, pictures[0]?.key]));
  });

  it("shows nothing when there is no suitable picture", () => {
    const settings = { onlyOwn: ["easypeasynotes"] };
    for (const id of ids(50)) {
      expect(pictureForCard({ id, category: "Easypeasy notes", heading: null }, [pic(ANYWHERE, "_", 1)], settings)).toBeNull();
      expect(pictureForCard({ id, category: "Finance", heading: null }, [], { onlyOwn: [] })).toBeNull();
    }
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

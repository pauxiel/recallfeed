import { describe, expect, it } from "vitest";
import { iconForCategory } from "../category-icons";

describe("iconForCategory", () => {
  it("picks an icon from words in the category name", () => {
    expect(iconForCategory("Bible study")).toBe("book");
    expect(iconForCategory("bible-study")).toBe("book");
    expect(iconForCategory("Sermon notes")).toBe("cross");
    expect(iconForCategory("Easypeasy notes")).toBe("leaf");
    expect(iconForCategory("Finance")).toBe("coin");
    expect(iconForCategory("MONEY_tips")).toBe("coin");
    expect(iconForCategory("Health")).toBe("heart");
    expect(iconForCategory("Reflections")).toBe("sun");
    expect(iconForCategory("Career ideas")).toBe("bulb");
  });

  it("uses the first matching icon when a name has several", () => {
    expect(iconForCategory("Bible money")).toBe("book");
  });

  it("matches whole words only", () => {
    expect(iconForCategory("Goddess")).toBe("notebook");
    expect(iconForCategory("Bookkeeping")).toBe("notebook");
  });

  it("falls back to a notebook", () => {
    expect(iconForCategory("Misc")).toBe("notebook");
    expect(iconForCategory("")).toBe("notebook");
  });
});

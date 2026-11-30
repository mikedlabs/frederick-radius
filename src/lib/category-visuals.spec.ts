import { describe, expect, it } from "vitest";
import { CATEGORIES } from "@/data/categories";
import {
  CATEGORY_FAMILIES,
  categoryFamilyIdForSlug,
  categoryVisualForSlug,
  matchesCategoryFamily,
} from "./category-visuals";

describe("unified category color, shape, and icon system", () => {
  it("gives every family a distinct shape, light color, dark color, and icon", () => {
    const shapes = new Set(CATEGORY_FAMILIES.map((f) => f.shape));
    const lightHexes = new Set(CATEGORY_FAMILIES.map((f) => f.lightHex));
    const darkHexes = new Set(CATEGORY_FAMILIES.map((f) => f.darkHex));
    const icons = new Set(CATEGORY_FAMILIES.map((f) => f.icon));
    expect(shapes.size).toBe(CATEGORY_FAMILIES.length);
    expect(lightHexes.size).toBe(CATEGORY_FAMILIES.length);
    expect(darkHexes.size).toBe(CATEGORY_FAMILIES.length);
    expect(icons.size).toBe(CATEGORY_FAMILIES.length);
  });

  it("maps every category in CATEGORIES to a valid family", () => {
    for (const cat of CATEGORIES) {
      const visual = categoryVisualForSlug(cat.slug);
      expect(visual.id).toBeTruthy();
      expect(visual.fillVar).toMatch(/^var\(--cat-[a-z]+-fill\)$/);
      expect(visual.textVar).toMatch(/^var\(--cat-[a-z]+-text\)$/);
    }
  });

  it("groups core local types consistently", () => {
    expect(categoryFamilyIdForSlug("restaurant")).toBe("food");
    expect(categoryFamilyIdForSlug("coffee")).toBe("coffee");
    expect(categoryFamilyIdForSlug("brewery")).toBe("drinks");
    expect(categoryFamilyIdForSlug("park")).toBe("outdoors");
    expect(categoryFamilyIdForSlug("museum")).toBe("arts");
    expect(categoryFamilyIdForSlug("shopping")).toBe("shops");
    expect(categoryFamilyIdForSlug("parking")).toBe("civic");
    expect(matchesCategoryFamily("winery", "drinks")).toBe(true);
    expect(matchesCategoryFamily("winery", "food")).toBe(false);
  });
});

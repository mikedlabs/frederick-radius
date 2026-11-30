import { CATEGORY_BY_SLUG } from "@/data/categories";

/**
 * Single source of truth for category colors, geometric shapes, and icons
 * across the Map (WebGL canvas sprites + clusters + legend), Filters,
 * Lists/PlaceCards, Today, and Business detail pages.
 *
 * Every family combines a distinct hue, a distinct geometric silhouette, and
 * an unmistakable icon so places stay distinguishable at a glance even for
 * color-vision-deficient readers and in both Obsidian Dark and Editorial Daylight.
 */
export type CategoryFamilyId =
  | "food"
  | "coffee"
  | "drinks"
  | "outdoors"
  | "arts"
  | "shops"
  | "civic";

export type CategoryShape =
  | "circle"
  | "rounded-square"
  | "diamond"
  | "triangle"
  | "hexagon"
  | "square"
  | "octagon";

export type CategoryFamilyVisual = {
  id: CategoryFamilyId;
  /** Short filter chip & map legend label */
  chipLabel: string;
  /** Descriptive label for tooltips, aria, and legends */
  label: string;
  /** Distinct silhouette rendered identically on map sprites and UI badges */
  shape: CategoryShape;
  /** Representative Lucide / CategoryIcon key */
  icon: "Utensils" | "Coffee" | "Wine" | "Trees" | "Palette" | "ShoppingBag" | "Building2";
  /** CSS custom property references defined in src/app/globals.css */
  fillVar: string;
  textVar: string;
  tintVar: string;
  /** Concrete hex colors for WebGL canvas sprite rendering (MapLibre GL) */
  lightHex: string;
  darkHex: string;
  /** Leaf & parent category slugs belonging to this family */
  slugs: readonly string[];
};

export const CATEGORY_FAMILIES: readonly CategoryFamilyVisual[] = [
  {
    id: "food",
    chipLabel: "Eat",
    label: "Dining & markets",
    shape: "circle",
    icon: "Utensils",
    fillVar: "var(--cat-food-fill)",
    textVar: "var(--cat-food-text)",
    tintVar: "var(--cat-food-tint)",
    lightHex: "#C8401B",
    darkHex: "#FF6B42",
    slugs: ["food", "restaurant", "pizza", "bakery", "ice-cream", "food-truck", "market"],
  },
  {
    id: "coffee",
    chipLabel: "Coffee",
    label: "Coffee & cafes",
    shape: "rounded-square",
    icon: "Coffee",
    fillVar: "var(--cat-coffee-fill)",
    textVar: "var(--cat-coffee-text)",
    tintVar: "var(--cat-coffee-tint)",
    lightHex: "#9A581B",
    darkHex: "#F59E0B",
    slugs: ["coffee"],
  },
  {
    id: "drinks",
    chipLabel: "Pour",
    label: "Bars & pour",
    shape: "diamond",
    icon: "Wine",
    fillVar: "var(--cat-drinks-fill)",
    textVar: "var(--cat-drinks-text)",
    tintVar: "var(--cat-drinks-tint)",
    lightHex: "#9D2446",
    darkHex: "#F45D85",
    slugs: ["bar", "brewery", "winery", "distillery"],
  },
  {
    id: "outdoors",
    chipLabel: "Outdoors",
    label: "Parks & trails",
    shape: "triangle",
    icon: "Trees",
    fillVar: "var(--cat-outdoors-fill)",
    textVar: "var(--cat-outdoors-text)",
    tintVar: "var(--cat-outdoors-tint)",
    lightHex: "#2A6B45",
    darkHex: "#34D399",
    slugs: ["outdoors", "park", "trail", "playground", "golf", "agritourism"],
  },
  {
    id: "arts",
    chipLabel: "Culture",
    label: "Arts & culture",
    shape: "hexagon",
    icon: "Palette",
    fillVar: "var(--cat-arts-fill)",
    textVar: "var(--cat-arts-text)",
    tintVar: "var(--cat-arts-tint)",
    lightHex: "#7E2C6F",
    darkHex: "#C084FC",
    slugs: ["arts", "museum", "gallery", "theater", "music", "public-art", "tours", "library"],
  },
  {
    id: "shops",
    chipLabel: "Shops",
    label: "Shops & wellness",
    shape: "square",
    icon: "ShoppingBag",
    fillVar: "var(--cat-shops-fill)",
    textVar: "var(--cat-shops-text)",
    tintVar: "var(--cat-shops-tint)",
    lightHex: "#1F6E7A",
    darkHex: "#38BDF8",
    slugs: [
      "shopping",
      "antiques",
      "book-store",
      "wellness",
      "yoga",
      "massage",
      "salon",
      "spa",
      "lodging",
      "family",
      "sports",
    ],
  },
  {
    id: "civic",
    chipLabel: "Civic",
    label: "Civic & practical",
    shape: "octagon",
    icon: "Building2",
    fillVar: "var(--cat-civic-fill)",
    textVar: "var(--cat-civic-text)",
    tintVar: "var(--cat-civic-tint)",
    lightHex: "#465A75",
    darkHex: "#94A3B8",
    slugs: [
      "civic",
      "government",
      "public-safety",
      "voting",
      "worship",
      "community",
      "services",
      "pharmacy",
      "hardware",
      "auto-care",
      "transit",
      "parking",
      "amenities",
    ],
  },
] as const;

export const CATEGORY_FAMILY_BY_ID: Readonly<Record<CategoryFamilyId, CategoryFamilyVisual>> =
  Object.fromEntries(CATEGORY_FAMILIES.map((family) => [family.id, family])) as Record<
    CategoryFamilyId,
    CategoryFamilyVisual
  >;

const SLUG_TO_FAMILY: Readonly<Record<string, CategoryFamilyId>> = Object.fromEntries(
  CATEGORY_FAMILIES.flatMap((family) => family.slugs.map((slug) => [slug, family.id])),
);

export function categoryFamilyIdForSlug(slug: string | undefined | null): CategoryFamilyId {
  if (!slug) return "civic";
  const normalized = slug.trim().toLowerCase();
  const direct = SLUG_TO_FAMILY[normalized];
  if (direct) return direct;
  const parent = CATEGORY_BY_SLUG[normalized]?.parent;
  if (parent && SLUG_TO_FAMILY[parent]) return SLUG_TO_FAMILY[parent];
  return "civic";
}

export function categoryVisualForSlug(slug: string | undefined | null): CategoryFamilyVisual {
  return CATEGORY_FAMILY_BY_ID[categoryFamilyIdForSlug(slug)];
}

export function categoryColorHex(slug: string | undefined | null, isDark: boolean): string {
  const family = categoryVisualForSlug(slug);
  return isDark ? family.darkHex : family.lightHex;
}

export function matchesCategoryFamily(
  placeCategorySlug: string | undefined | null,
  familyId: CategoryFamilyId | null,
): boolean {
  if (!familyId) return true;
  return categoryFamilyIdForSlug(placeCategorySlug) === familyId;
}

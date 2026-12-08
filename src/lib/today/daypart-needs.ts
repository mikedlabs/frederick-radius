/**
 * What most people want out and about, by daypart — the place-side companion
 * to the time-aware masthead. /today leaned event-heavy, so at 8 AM it never
 * put coffee in front of you and at 6 PM it never led with dinner (owner,
 * 2026-07-20: "should the today page list the most common things people would
 * want in the AM, midday, and evening... i dont see the list of places").
 *
 * Pure + unit-tested. The server component reads the current Eastern hour,
 * calls this, and fills each need with the top OPEN-NOW places of its
 * category. Boundaries match the masthead / evening gear (17:00 = evening).
 */

import { scopeToParam, type Scope } from "@/lib/scope";
import type { WeatherLean } from "./weatherLean";

export type DaypartNeed = {
  /** Human label for what people want ("Coffee", "Dinner"). */
  label: string;
  /** Catalog category slug to pull open-now places from. */
  category: string;
  /** Where "see all" links. */
  href: string;
};

/**
 * The availability-ordered "see all" destination for a daypart need. This
 * lives here, in the pure server-safe module, because the SERVER html must
 * already carry it: a heading that says "Confirmed open now" cannot send a
 * pre-hydration tap (or the fallback after a failed live refresh) to a
 * popularity-sorted /category page that never orders by open status. The
 * client shelf refines the same href with the person's coarse browsing
 * scope; exact device coordinates stay in session storage and the URL
 * carries only the noun/facet and that scope.
 *
 * Breweries are the deliberate exception: /beer is its own product surface,
 * so the brewery row keeps it on the server and client paths alike instead
 * of letting /nearby?c=breweries silently replace it.
 */
export function daypartBrowseHref(
  category: string,
  label: string,
  scope: Scope | null = null,
): string | null {
  if (category === "brewery") return "/search?q=brewery";
  const normalizedLabel = label.toLowerCase();
  const target =
    category === "coffee"
      ? { craving: "coffee" }
      : category === "bakery"
        ? { craving: "breakfast" }
        : category === "restaurant"
          ? {
              craving: normalizedLabel.includes("lunch")
                ? "lunch"
                : normalizedLabel.includes("dinner")
                  ? "dinner"
                  : normalizedLabel.includes("still")
                    ? "late"
                    : "food",
            }
          : category === "bar"
            ? { craving: "drinks", facet: "bar" }
            : category === "ice-cream"
              ? { craving: "ice-cream" }
              : category === "museum"
                ? { craving: "art", facet: "museum" }
                : category === "book-store"
                  ? { craving: "shops", facet: "book-store" }
                  : category === "park"
                    ? { craving: "outside", facet: "park" }
                    : null;
  if (!target) return null;

  const params = new URLSearchParams({ c: target.craving });
  if ("facet" in target && target.facet) params.set("facet", target.facet);
  if (scope) params.set("in", scopeToParam(scope));
  return `/nearby?${params.toString()}`;
}

/**
 * The generic open-now destination for Today's brief "Confirmed open now"
 * heading. Brief mode hides category tabs, so linking a generic open-now
 * heading to a single category (such as bars after 9 PM) contradicted the
 * label. Carry the active scope so town and county lenses stay aligned.
 */
export function openNowBrowseHref(scope: Scope | null = null): string {
  if (!scope) return "/open-now";
  const params = new URLSearchParams({ in: scopeToParam(scope) });
  return `/open-now?${params.toString()}`;
}

/** Every category below has a mapping, so the fallback is unreachable today;
 *  it exists so a future need added without one still links somewhere that
 *  honors the shelf's open-now claim. */
function need(label: string, category: string): DaypartNeed {
  return {
    label,
    category,
    href: daypartBrowseHref(category, label) ?? "/open-now",
  };
}

/** Weather-leaned additions (see lib/today/weatherLean): on a wet day the
 *  shelf leads with indoor browsing; on a 92°+ day, with cool-down treats.
 *  Never duplicates a category the daypart already carries. */
const WET_NEEDS: DaypartNeed[] = [
  need("Museums & indoors", "museum"),
  need("Bookstores & cozy corners", "book-store"),
];
const HOT_NEEDS: DaypartNeed[] = [need("Ice cream & cool treats", "ice-cream")];
const COLD_NEEDS: DaypartNeed[] = [
  need("Coffee & warm stops", "coffee"),
  need("Bookstores & cozy corners", "book-store"),
  need("Museums & indoors", "museum"),
];
const MILD_NEEDS: DaypartNeed[] = [need("Parks & creek walks", "park")];

export type { WeatherLean };

export function daypartNeeds(
  easternHour: number,
  lean?: WeatherLean,
  easternDayOfWeek?: number,
): DaypartNeed[] {
  const base = baseDaypartNeeds(easternHour, easternDayOfWeek ?? 1);
  if (!lean) return base;
  const leanList =
    lean === "wet"
      ? WET_NEEDS
      : lean === "hot"
        ? HOT_NEEDS
        : lean === "cold"
          ? COLD_NEEDS
          : MILD_NEEDS;
  const extras = leanList.filter(
    (extra) => !base.some((b) => b.category === extra.category),
  );
  return [...extras, ...base];
}

function baseDaypartNeeds(easternHour: number, easternDayOfWeek: number): DaypartNeed[] {
  const h = ((easternHour % 24) + 24) % 24;
  const isWeekend = easternDayOfWeek === 0 || easternDayOfWeek === 6;

  // Morning 5–11: the first-cup + breakfast window.
  if (h >= 5 && h < 11) {
    if (isWeekend && h >= 9) {
      return [need("Brunch", "restaurant"), need("Coffee", "coffee"), need("Breakfast & bakeries", "bakery")];
    }
    return [need("Coffee", "coffee"), need("Breakfast & bakeries", "bakery")];
  }
  // Midday 11–16: lunch, with a coffee backstop.
  if (h >= 11 && h < 16) {
    return [need("Lunch", "restaurant"), need("Coffee & cafes", "coffee")];
  }
  // Evening 16–21: dinner and drinks (matches the 17:00 evening gear closely
  // enough; dinner planning starts before 5).
  if (h >= 16 && h < 21) {
    return [
      need("Dinner", "restaurant"),
      need("Breweries & taprooms", "brewery"),
      need("Bars", "bar"),
    ];
  }
  // Late 21–05: who's still serving.
  return [need("Bars open late", "bar"), need("Still serving", "restaurant")];
}

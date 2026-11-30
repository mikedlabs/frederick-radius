import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";

/**
 * SATNA #2 — Named ready-made local outings across every Frederick County
 * municipality (all 12 incorporated municipalities + Urbana).
 *
 * Every stop slug resolves to a real public place in places-client.json, with
 * an explicit starting point, one anchor main stop, and a clear duration so
 * Today, Map, and Saved share one grounded set of town routes.
 */
export type TownOuting = {
  id: string;
  municipality: string;
  title: string;
  subtitle: string;
  durationLabel: string;
  startPoint: string;
  mainStop: string;
  stopSlugs: readonly string[];
  guideHref?: string;
};

export const TOWN_OUTINGS: readonly TownOuting[] = [
  {
    id: "downtown-frederick-2h",
    municipality: "frederick",
    title: "Downtown Frederick in 2 hours",
    subtitle: "Coffee on Market Street, Carroll Creek bridges, art galleries, and Baker Park.",
    durationLabel: "2 hours · walkable",
    startPoint: "Gravel & Grind",
    mainStop: "Carroll Creek Linear Park",
    stopSlugs: [
      "gravel-and-grind-frederick",
      "carroll-creek-linear-park-frederick",
      "delaplaine-arts-center-frederick",
      "baker-park-frederick",
    ],
    guideHref: "/today/two-hours-downtown",
  },
  {
    id: "brunswick-rail-towpath",
    municipality: "brunswick",
    title: "Brunswick Rail & Towpath Walk",
    subtitle: "Church cafe espresso, rail museum history, the C&O Canal, and a local pint.",
    durationLabel: "2 hours · walkable",
    startPoint: "Beans in the Belfry",
    mainStop: "C&O Canal Towpath",
    stopSlugs: [
      "beans-in-the-belfry-brunswick",
      "brunswick-heritage-museum",
      "c-and-o-canal-brunswick",
      "smoketown-brewing-brunswick",
    ],
  },
  {
    id: "middletown-main-creamery",
    municipality: "middletown",
    title: "Middletown Main Street & Creamery",
    subtitle: "Historic Main Street lunch, farm-fresh dairy, and a Catoctin valley vineyard.",
    durationLabel: "2.5 hours · short drive",
    startPoint: "The Main Cup",
    mainStop: "South Mountain Creamery",
    stopSlugs: [
      "main-cup-middletown",
      "south-mountain-creamery-middletown",
      "orchid-cellar-meadery-middletown",
    ],
  },
  {
    id: "thurmont-catoctin-loop",
    municipality: "thurmont",
    title: "Thurmont Catoctin Afternoon",
    subtitle: "Trolley trail walk, Catoctin mountain overlook, and a foothills vineyard stop.",
    durationLabel: "3 hours · scenic drive",
    startPoint: "Thurmont Trolley Trail",
    mainStop: "Catoctin Mountain Park",
    stopSlugs: [
      "thurmont-trolley-trail-thurmont",
      "catoctin-mountain-park",
      "cunningham-falls-state-park-thurmont",
      "catoctin-breeze-vineyard-thurmont",
    ],
  },
  {
    id: "new-market-coffee-antiques",
    municipality: "new-market",
    title: "New Market Coffee & Historic Main",
    subtitle: "Morning pour on Main Street, local kitchen lunch, and Plains ridge views.",
    durationLabel: "2 hours · walkable core",
    startPoint: "5 West Cafe",
    mainStop: "Prospect Pantry",
    stopSlugs: [
      "5-west-cafe-new-market",
      "prospect-pantry-new-market",
      "new-market-plains-vineyards-new-market",
    ],
  },
  {
    id: "emmitsburg-campus-town",
    municipality: "emmitsburg",
    title: "Emmitsburg Historic Square Loop",
    subtitle: "Coffee near the Mount, classic square tavern, and historic carriage house dining.",
    durationLabel: "2 hours · easy pace",
    startPoint: "McGowan Center",
    mainStop: "Ott House Pub",
    stopSlugs: [
      "mcgowan-center-emmitsburg",
      "ott-house-emmitsburg",
      "carriage-house-inn-restaurant-catering-emmitsburg",
    ],
  },
  {
    id: "mount-airy-ridge-tasting",
    municipality: "mount-airy",
    title: "Mount Airy Ridge & Farm Brewery",
    subtitle: "Local cafe stop followed by farm-brewed pints and hillside vineyards.",
    durationLabel: "2.5 hours · short drive",
    startPoint: "Superfoods Cafe & Market",
    mainStop: "Milkhouse Brewery",
    stopSlugs: [
      "superfoods-cafe-market-mount-airy",
      "milkhouse-brewery-mt-airy",
      "black-ankle-vineyards-mount-airy",
    ],
  },
  {
    id: "walkersville-rail-coffee",
    municipality: "walkersville",
    title: "Walkersville Rail & Creek Morning",
    subtitle: "Espresso at Whistle Stop, vintage scenic rail, and neighborhood lunch.",
    durationLabel: "2 hours · family friendly",
    startPoint: "Whistle Stop Coffee",
    mainStop: "Walkersville Southern Railroad",
    stopSlugs: [
      "whistle-stop-coffee-walkersville",
      "walkersville-southern-railroad",
      "el-rancho-restaurant-walkersville",
    ],
  },
  {
    id: "myersville-valley-stop",
    municipality: "myersville",
    title: "Myersville Valley Coffee & Park",
    subtitle: "Small-town cafe morning, meadow park stroll, and a country farm market.",
    durationLabel: "1.5 hours · relaxed",
    startPoint: "Hebrews Cafe",
    mainStop: "Doubs Meadow Park",
    stopSlugs: [
      "hebrews-cafe-myersville",
      "doubs-meadow-park-myersville",
      "martins-farm-market-myersville",
    ],
  },
  {
    id: "woodsboro-quiet-morning",
    municipality: "woodsboro",
    title: "Woodsboro Country Morning",
    subtitle: "Classic town market, hometown diner meal, and farmstead creamery cones.",
    durationLabel: "2 hours · country loop",
    startPoint: "Trout's Market",
    mainStop: "Glamourview Creamery",
    stopSlugs: [
      "trouts-market-woodsboro",
      "the-olde-towne-restaurant-woodsboro",
      "glamourview-creamery-woodsboro",
    ],
  },
  {
    id: "burkittsville-south-mountain",
    municipality: "burkittsville",
    title: "Burkittsville South Mountain Loop",
    subtitle: "Gap trail overlook at Gathland, historic streetscape, and orchard cider.",
    durationLabel: "2.5 hours · scenic ridge",
    startPoint: "Gathland State Park",
    mainStop: "Burkittsville Historic District",
    stopSlugs: [
      "gathland-state-park-burkittsville",
      "burkittsville-historic-district-burkittsville",
      "little-red-barn-ice-cream-cafe-burkittsville",
      "willow-oaks-craft-cider-and-wine-burkittsville",
    ],
  },
  {
    id: "rosemont-potomac-corridor",
    municipality: "rosemont",
    title: "Rosemont to Potomac & Canal",
    subtitle: "Quiet residential overlook paired with Brunswick rail coffee and the towpath.",
    durationLabel: "1.5 hours · river corridor",
    startPoint: "Rosemont",
    mainStop: "C&O Canal Towpath",
    stopSlugs: [
      "rosemont-rosemont",
      "beans-in-the-belfry-brunswick",
      "c-and-o-canal-brunswick",
    ],
  },
  {
    id: "urbana-sugarloaf-dinner",
    municipality: "urbana",
    title: "Urbana Sugarloaf & Dinner Loop",
    subtitle: "Sugarloaf Mountain hike followed by handmade pasta in Urbana.",
    durationLabel: "3 hours · hike and dinner",
    startPoint: "Sugarloaf Mountain",
    mainStop: "Mangia e Bevi",
    stopSlugs: [
      "sugarloaf-mountain-urbana",
      "mangia-e-bevi-urbana",
      "monocacy-crossing-restaurant-frederick",
    ],
  },
] as const;

export const TOWN_OUTING_BY_MUNI: Readonly<Record<string, TownOuting>> = Object.fromEntries(
  TOWN_OUTINGS.map((outing) => [outing.municipality, outing]),
);

export function townOutingForScope(townSlug: string | null | undefined): TownOuting {
  if (townSlug && TOWN_OUTING_BY_MUNI[townSlug]) {
    return TOWN_OUTING_BY_MUNI[townSlug];
  }
  return TOWN_OUTING_BY_MUNI.frederick;
}

export function townOutingLabel(townSlug: string | null | undefined): string {
  const outing = townOutingForScope(townSlug);
  const muniName = MUNICIPALITY_BY_SLUG[outing.municipality]?.name ?? "Frederick";
  return `${outing.title} (${muniName})`;
}

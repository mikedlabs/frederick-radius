import { PRODUCT_NAMES } from "@/lib/product-names";

/**
 * App-page registry — the guide, tool, and directory surfaces the app
 * itself ships, made searchable. Typing what a page ANSWERS should find
 * the page: "public restroom" → Amenities, "post office" → Shipping,
 * "power outage" → Pulse, "brunch" → the brunch guide. Before this,
 * search knew places/events/towns/categories but not the app's own
 * best answers (only eight hand-picked overlay quick actions).
 *
 * Titles/blurbs mirror each page's own metadata (the shipped truth).
 * Keywords are the words residents type, kept tight — every keyword is a
 * claim that the page answers it, so no keyword rides on a page that
 * would disappoint. Pure data, client-safe.
 */

export type AppPage = {
  href: string;
  title: string;
  /** One line of what the page answers, in the page's own voice. */
  blurb: string;
  /** Words and short phrases that should find this page. */
  keywords: string[];
  /** Opt out when a dated campaign title contains generic words like a year. */
  indexTitle?: boolean;
};

export const APP_PAGES: AppPage[] = [
  // ── Events & planning ──
  { href: "/events", title: "Events", blurb: "See listed events happening today, tonight, this weekend, or later.", keywords: ["events", "things to do", "whats happening", "today", "tonight", "this weekend"] },
  { href: "/events/calendar", title: "Event calendar", blurb: "Browse listed Frederick County events on a month calendar.", keywords: ["event calendar", "events calendar", "calendar", "month view"] },

  // ── Practical tools ──
  { href: "/map", title: "Map Frederick County", blurb: "Browse the county map and turn practical local layers on or off.", keywords: ["map", "county map", "map layers", "explore map"] },
  { href: "/parking", title: "Parking guide", blurb: "Find downtown garages and event parking, including ParkMobile zones.", keywords: ["parking", "garage", "parkmobile"] },
  { href: "/transit", title: "Transit & buses", blurb: "See where county TransIT routes run and when.", keywords: ["bus", "transit", "marc", "commuter"] },
  { href: "/contacts", title: "County & city services", blurb: "Find phone numbers for county and city services.", keywords: ["contacts", "who do i call", "county services", "city services", "government", "311"] },
  { href: "/access", title: "Communication access", blurb: "Find Deaf-community places, accessible events, written help, transit assistance, and official access information.", keywords: ["deaf", "hard of hearing", "asl", "captions", "interpreter", "relay", "communication access", "accessibility"] },
  { href: "/amenities", title: "Nearby essentials", blurb: "Find the closest mapped restroom, water, trash, dog bags, seating, or power.", keywords: ["restroom", "restrooms", "bathroom", "bathrooms", "toilet", "water", "trash", "dog bags", "bench", "seating", "power", "wifi", "ev charging", "charger", "phone charging", "power outlet", "power outlets", "bike rack", "picnic", "water fountain"] },
  { href: "/ask", title: PRODUCT_NAMES.ask.pageTitle, blurb: PRODUCT_NAMES.ask.description, keywords: ["ask radius", "help me decide", "recommendation", "what should i do", "plan something"] },
  { href: "/plan", title: PRODUCT_NAMES.outingPlanner.pageTitle, blurb: PRODUCT_NAMES.outingPlanner.description, keywords: ["itinerary", "plan my day", "day plan", "outing planner"] },
  { href: "/open-now", title: "Open right now", blurb: "Find places whose posted hours indicate they are open, ranked from your selected town.", keywords: ["open now", "open late", "still open", "whats open"] },
  { href: "/nearby", title: "Nearby", blurb: "Rank useful places from a real location or a chosen town.", keywords: ["near me", "closest", "around me", "nearby"] },

  // ── Live county status ──
  { href: "/pulse", title: PRODUCT_NAMES.liveConditions.pageTitle, blurb: PRODUCT_NAMES.liveConditions.description, keywords: ["traffic", "power outage", "outage", "school closings", "road conditions", "live conditions", "pulse"] },

  // ── Directories & discovery ──
  { href: "/search", title: "Search everything", blurb: "Search Radius places, events, towns, guides, and working tools.", keywords: ["search", "find", "search everything"] },
  { href: "/places", title: "Places, A to Z", blurb: "Browse the place index and switch between list and map views.", keywords: ["directory", "all places", "a to z", "listings"] },
  { href: "/towns", title: "Towns and communities", blurb: "Choose an area to see place counts and upcoming events.", keywords: ["towns", "municipalities", "villages"] },
  { href: "/parks", title: "Parks & open space", blurb: "Browse Radius's reviewed park and open-space listings.", keywords: ["parks", "playground", "playgrounds", "open space", "dog park"] },
  { href: "/trails", title: "Trails", blurb: "Browse reviewed trails, with surface and length where available.", keywords: ["trail", "trails", "hike", "hiking", "biking"] },
  { href: "/emergency", title: "Emergency & urgent care", blurb: "Call 911, the county ER, urgent care, and the poison and crisis lines.", keywords: ["emergency", "911", "hospital", "emergency room", "er", "urgent care", "poison control", "frederick health", "ambulance", "crisis line"] },
  { href: "/report", title: "Add a map note", blurb: "Send Radius a useful field note about a mapped location.", keywords: ["add map note", "map note", "field note", "report map issue"] },
  { href: "/submit/event", title: "Add an event", blurb: "Submit a local event for review.", keywords: ["add event", "submit event", "post an event"] },
  { href: "/submit/place", title: "Add a place", blurb: "Tell Radius about a Frederick County place that is missing.", keywords: ["add place", "submit place", "missing place", "suggest place"] },

  // ── Yours ──
  { href: "/my-radius", title: "Saved", blurb: "Review your saved places, events, routes, and taps.", keywords: ["saved", "favorites", "bookmarks"] },
  { href: "/settings", title: "Settings", blurb: "Choose your home area and tune Radius for your needs.", keywords: ["settings", "home town", "home area", "preferences", "phone feedback", "haptics"] },
];

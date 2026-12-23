import { chooseTodayArea, todayArea } from "./today-controls";
import { expect, test, type BrowserContext, type Locator, type Page, type TestInfo } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import catalog from "../src/data/places-client.json";
import { CREDITED_LOCAL_PLACE_PHOTOS } from "../src/data/credited-local-place-photos";
import { getOwnedPlacePhoto } from "../src/lib/owned-place-photos";
import { seasonalPanorama } from "../src/lib/today/seasonal-panorama";
import { downtownFeatureForToday } from "../src/lib/today/local-outing-guides";
import { dismissReturnBridge, emptyReturnBridgeState, RETURN_BRIDGE_STORAGE_KEY } from "../src/lib/return-bridge";

/** Real compiled Today/Map components, local reviewed photograph bytes, and
 * declared HTTP browse DTOs. No fixture claims that a venue is currently open,
 * that these are live recommendations, or that a basemap has painted. */
test.use({ isMobile: true, hasTouch: true, serviceWorkers: "block" });

const creekSlug = "carroll-creek-linear-park-frederick";
const lockSlug = "co-canal-lock-30-brunswick";
const creek = catalog.find((place) => place.slug === creekSlug)!;
const lock = catalog.find((place) => place.slug === lockSlug)!;
const otherMapPlace = catalog.find((place) => place.slug === "baker-park-frederick")!;
const creekPhoto = getOwnedPlacePhoto(creekSlug)!;
const lockPhoto = CREDITED_LOCAL_PLACE_PHOTOS[lockSlug].image;
const primarySlug = "joseph-dill-baker-memorial-carillon-bell-tower";
const primaryPhoto = getOwnedPlacePhoto(primarySlug)!;
const walkingPhoto = downtownFeatureForToday(new Date()).downtown;
const secondDiscoveryPhoto = getOwnedPlacePhoto("sophie-madigans-playground-frederick")!;
const failureSignal = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
const returnTo = "/search?q=Creek&in=frederick&kind=place";
const mapPath = `/map?${new URLSearchParams({ q: "Creek", in: "frederick", c: "-77.4100,39.4150,12.4", show: "transit", layers: "parks", returnTo })}`;

type SearchOutcome = "match" | "nonmatch" | "empty";
type SearchRead = { query: string | null; scope: string | null; origin: string | null; phase: number; completed?: SearchOutcome };
type HeldSearch = { phase: number; promise: Promise<void>; release: () => void; outcome: SearchOutcome };

type Evidence = {
  fixture: true;
  proofBoundary: string;
  errors: string[];
  blocked: string[];
  images: string[];
  failedImages: string[];
  measurements: Record<string, unknown>;
  wantScopes: Array<string | null>;
  metadataReads: string[];
  searchReads: SearchRead[];
  localHttpCspAdjusted: boolean;
};
const evidenceByPage = new WeakMap<Page, Evidence>();

test.afterEach(async ({ page }, info) => {
  const evidence = evidenceByPage.get(page);
  if (!evidence) return;
  const path = info.outputPath("declared-fixture-runtime.json");
  await writeFile(path, JSON.stringify(evidence, null, 2));
  await info.attach("declared-fixture-runtime", { path, contentType: "application/json" });
});

function imageSource(requestUrl: URL, origin: string) {
  return requestUrl.pathname === "/_next/image"
    ? new URL(requestUrl.searchParams.get("url") ?? "", origin)
    : requestUrl;
}

async function prepare(context: BrowserContext, page: Page, baseURL: string | undefined, options: { recoverPicks?: boolean; map?: boolean; failCreek?: boolean; failDiscovery?: boolean; holdMetadata?: boolean; holdScopedSearch?: boolean } = {}) {
  if (!baseURL || !["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname)) {
    throw new Error("Declared visual-depth acceptance may run only against the owned loopback compiled server.");
  }
  const origin = new URL(baseURL).origin;
  const evidence: Evidence = {
    fixture: true,
    proofBoundary: "Real compiled UI and exact bundled venue photographs; fictional browse availability. External providers, model calls, writes and rendered-basemap claims are excluded.",
    errors: [], blocked: [], images: [], failedImages: [], measurements: {}, wantScopes: [], metadataReads: [], searchReads: [], localHttpCspAdjusted: false,
  };
  evidenceByPage.set(page, evidence);
  page.on("pageerror", (error) => evidence.errors.push(error.message));
  let lockFails = false;
  let releaseMetadata!: () => void;
  const metadataGate = new Promise<void>((resolve) => { releaseMetadata = resolve; });
  if (!options.holdMetadata) releaseMetadata();
  const heldSearches: HeldSearch[] = [];
  const holdSearch = () => {
    let release!: () => void;
    const promise = new Promise<void>((resolve) => { release = resolve; });
    const gate: HeldSearch = { phase: heldSearches.length, promise, release, outcome: "match" };
    heldSearches.push(gate);
    return gate;
  };
  let activeSearch = options.holdScopedSearch ? holdSearch() : null;
  await context.addCookies([{ name: "fr_onboarded", value: "1", domain: new URL(origin).hostname, path: "/" }]);
  await context.addInitScript(({ key, bridge, map }) => {
    localStorage.setItem("fr:scope:v1", "county");
    localStorage.setItem("fr:appearance:v1", "light");
    localStorage.setItem("fr_map_location_intro_v1", "dismissed");
    localStorage.setItem(key, JSON.stringify(bridge));
    document.cookie = "fr_scope=county; path=/";
    if (map) {
      // Exercise the actual useful outage surface, not an unpainted map that
      // happens to expose a search field before its renderer fails.
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...args: unknown[]) {
        if (/webgl/.test(kind)) return null;
        return original.call(this, kind as "2d", ...args);
      } as typeof original;
    }
  }, { key: RETURN_BRIDGE_STORAGE_KEY, bridge: dismissReturnBridge(emptyReturnBridgeState()), map: Boolean(options.map) });

  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin || !["GET", "HEAD"].includes(request.method())) {
      evidence.blocked.push(`${request.method()} ${url.origin}${url.pathname}`);
      return route.abort("blockedbyclient");
    }
    if (context.browser()?.browserType().name() === "webkit" && request.isNavigationRequest() && request.resourceType() === "document" && url.protocol === "http:") {
      // Existing WebKit loopback transport allowance only. Keep real HTML and
      // all other CSP directives; this spec never exercises public HTTPS.
      const response = await route.fetch();
      const headers = response.headers();
      if (headers["content-security-policy"]) {
        const original = headers["content-security-policy"].split(";");
        const directives = original.filter((directive) => directive.trim().toLowerCase() !== "upgrade-insecure-requests");
        evidence.localHttpCspAdjusted ||= original.length !== directives.length;
        headers["content-security-policy"] = directives.join(";");
      }
      return route.fulfill({ response, headers });
    }
    if (url.pathname === "/api/auth/me") return route.fulfill({ json: { user: null } });
    if (url.pathname === "/api/want") {
      const scope = url.searchParams.get("scope");
      evidence.wantScopes.push(scope);
      const isBrunswick = scope?.includes("brunswick") ?? false;
      const place = isBrunswick ? lock : creek;
      return route.fulfill({ json: {
        hero: { slug: place.slug, name: place.name, photo: null, where: isBrunswick ? "Brunswick" : "Frederick", fact: "Hours not confirmed", confidence: "unconfirmed" },
        also: [], soon: null, later: [], notable: [], contextSource: isBrunswick ? "town" : "county",
        contextLabel: isBrunswick ? "Brunswick" : "Frederick County", browseHref: `/places?in=${isBrunswick ? "brunswick" : "county"}`,
      } });
    }
    if (url.pathname === "/api/today/events") {
      // Exercise the normal calendar recovery path if the server lacks a snapshot.
      // These fictional records have no imagery or current availability claims.
      if (options.recoverPicks) {
        evidence.measurements.recoveredPicks = true;
        const pick = { slug: "fixture-evening", title: "Evening rehearsal", venue: "Fixture Hall",
          municipality: "Frederick", time: "7 PM", moment: "Tonight", image: null, free: true };
        return route.fulfill({ json: { events: [pick], partial: false,
          tomorrow: { ...pick, slug: "fixture-matinee", title: "Matinee", time: "2 PM", moment: "Later" } } });
      }
      return route.fulfill({ json: { events: [], partial: false } });
    }
    if (url.pathname === "/api/map/places") return route.fulfill({ json: { generatedAt: new Date().toISOString(),
      places: (options.map ? [creek, otherMapPlace] : [creek]).map((place) => ({
        slug: place.slug, name: place.name, category: place.category, geom: place.geom, municipality: place.municipality,
        source: place.source, is_verified: place.is_verified, field_notes: place.field_notes,
        short_blurb: place.short_blurb, primary_type: place.primary_type, open_status: { state: "unknown" },
      })),
    } });
    if (url.pathname === "/api/search") {
      const gate = activeSearch;
      const read: SearchRead = { query: url.searchParams.get("q"), scope: url.searchParams.get("in"),
        origin: url.searchParams.get("origin"), phase: gate?.phase ?? -1 };
      evidence.searchReads.push(read);
      if (options.holdScopedSearch) {
        // Delay ONLY the real scoped canonical-search transport. The live map
        // records, selected-card source plan, filters and URL stay untouched.
        expect(read.query).toBe(creek.name);
        expect(read.scope).toBe("frederick");
        expect(read.origin).toBe("map");
        if (!gate) throw new Error("The scoped-search fixture must declare its response phase.");
        await gate.promise;
      }
      const outcome = gate?.outcome ?? "match";
      const place = outcome === "nonmatch" ? otherMapPlace : creek;
      await route.fulfill({ json: { results: outcome === "empty" ? [] : [{ type: "place", id: `place:${place.slug}`, title: place.name,
        subtitle: place.municipality, href: `/places/${place.slug}`, lng: place.geom.lng, lat: place.geom.lat }] } });
      read.completed = outcome;
      return;
    }
    if (url.pathname.startsWith("/api/places/map-card/")) {
      evidence.metadataReads.push(decodeURIComponent(url.pathname.split("/").at(-1)!));
      await metadataGate;
      return route.fulfill({ status: 503, json: { error: "Declared unavailable metadata; reviewed free image identity remains real" } });
    }
    if (request.resourceType() === "image") {
      const source = imageSource(url, origin);
      const imagePath = decodeURIComponent(source.pathname);
      if (source.origin !== origin || !["/images/", "/history-photos/", "/place-photos/", "/brand/", "/icons/"].some((prefix) => imagePath.startsWith(prefix))) {
        evidence.blocked.push(`IMAGE ${source.origin}${source.pathname}`);
        return route.abort("blockedbyclient");
      }
      evidence.images.push(imagePath);
      if ((options.failCreek && imagePath === creekPhoto.src) || (options.failDiscovery && imagePath === primaryPhoto.src) || (lockFails && imagePath === lockPhoto.src)) {
        evidence.failedImages.push(imagePath);
        return route.fulfill({ headers: { "Cache-Control": "no-store" }, contentType: "image/gif", body: failureSignal });
      }
      if ([creekPhoto.src, lockPhoto.src, primaryPhoto.src, secondDiscoveryPhoto.src, walkingPhoto].includes(imagePath)) {
        return route.fulfill({ headers: { "Cache-Control": "no-store" }, contentType: "image/jpeg", body: await readFile(`public${imagePath}`) });
      }
      return route.continue();
    }
    if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 503, json: { error: "Optional read unavailable in the declared visual-depth fixture" } });
    return route.continue();
  });
  return { evidence, releaseMetadata, failLock: () => { lockFails = true; },
    holdScopedSearch: () => { activeSearch = holdSearch(); return activeSearch.phase; },
    releaseScopedSearch: (outcome: SearchOutcome) => {
      if (!activeSearch) throw new Error("No declared scoped search is held.");
      activeSearch.outcome = outcome;
      activeSearch.release();
    },
    releaseAllSearch: () => { for (const gate of heldSearches) gate.release(); },
  };
}

async function decoded(image: Locator, expected: string) {
  await expect(image).toHaveCount(1);
  await expect.poll(() => image.evaluate((node) => {
    const photo = node as HTMLImageElement;
    return photo.complete && photo.naturalWidth > 1 && photo.naturalHeight > 1;
  })).toBe(true);
  const source = await image.evaluate((node) => {
    const photo = node as HTMLImageElement;
    const url = new URL(photo.currentSrc || photo.src, document.baseURI);
    return decodeURIComponent(url.searchParams.get("url") ?? url.pathname);
  });
  expect(source).toBe(expected);
}

async function assertWidth(page: Page) {
  const widths = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
  if (Math.max(widths.document, widths.body) > widths.viewport + 1) {
    const edges = await page.evaluate(() => Array.from(document.querySelectorAll("body *"))
      .filter(node => node.getBoundingClientRect().right > innerWidth + 1)
      .map(node => [node.tagName, node.getAttribute("class")?.slice(0, 60), node.getBoundingClientRect().right, node.textContent?.trim().slice(0,24)])
      .filter(row => Number(row[2]) <= document.body.scrollWidth + 2).sort((a,b) => Number(b[2]) - Number(a[2])).slice(0, 12));
    throw new Error(`Horizontal overflow at ${widths.viewport}px. Check ${JSON.stringify(edges)}`);
  }
  expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
  expect(widths.body).toBeLessThanOrEqual(widths.viewport + 1);
  return widths;
}

async function target44(control: Locator) {
  // Geometry-only ownership check. Native scrolling budgets below do not use
  // this helper, scripted focus, or target scrolling to manufacture arrival.
  await control.evaluate((node) => node.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }));
  let receipt: unknown;
  await expect.poll(async () => {
    const result = await control.evaluate((node) => {
      const r = node.getBoundingClientRect();
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      const points = [[x, y], [x - 21, y], [x + 21, y], [x, y - 21], [x, y + 21]];
      return { width: r.width, height: r.height, x: r.x, y: r.y,
        hits: points.map(([px, py]) => px >= 0 && py >= 0 && px < innerWidth && py < innerHeight && node.contains(document.elementFromPoint(px, py))) };
    });
    receipt = result;
    return Math.round(result.width * 100) / 100 >= 44 && Math.round(result.height * 100) / 100 >= 44 && result.hits.every(Boolean);
  }, { message: "The actual 44px control must own its center and four interior edge probes" }).toBe(true);
  return receipt;
}

async function attach(info: TestInfo, name: string, receipt: unknown) {
  const path = info.outputPath(`${name}.json`);
  await writeFile(path, JSON.stringify(receipt, null, 2));
  await info.attach(name, { contentType: "application/json", path });
}

async function todayReady(page: Page, path = "/today?in=county") {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await expect(todayArea(page)).toBeEnabled();
  await expect(page.locator("[data-today-weather] [data-weather-state]")).toHaveAttribute("data-weather-state", /^(available|safety-only|unavailable)$/);
  await page.evaluate(() => document.fonts.ready);
}

// The dashboard owns the first photograph. The guide still has to decode
// its own exact seasonal photograph lower down the page.
async function dashboardPhoto(page: Page) {
  const cover = page.locator("[data-today-masthead] a[data-today-cover]");
  await expect(cover).toBeVisible();
  await expect(cover.locator("strong")).toBeVisible();
  await expect(cover.locator("small")).toBeVisible();
  const hero = cover.locator("img");
  await expect(hero).toHaveCount(1);
  await expect(hero).toHaveAttribute("alt", "");
  const src = await hero.evaluate((image: HTMLImageElement) => {
    const url = new URL(image.currentSrc || image.src, document.baseURI);
    return decodeURIComponent(url.searchParams.get("url") ?? url.pathname);
  });
  expect(src).toMatch(/^\/images\/seasons\/(winter|spring|summer|fall)\/[^/]+\.jpg$/i);
  await decoded(hero, src);
  return src;
}

async function todayTargets(page: Page, quick: Locator) {
  const weather = page.locator("[data-today-weather]");
  const summary = weather.locator("summary[data-today-weather-summary]");
  const direct = weather.locator('a[href="/pulse?open=weather"]');
  const transport = page.locator("details[data-today-transport] > summary");
  const targets = [];
  for (const control of [page.getByRole("link", { name: "Find a place, service, event, or answer", exact: true }),
    todayArea(page), page.locator("a[data-today-cover]"), transport, page.locator("#whats-on [data-today-section-heading] a"),
    ...await page.locator("[data-events-weekend-calendar] a").all(),
    ...await page.getByRole("group", { name: "Start here", exact: true }).getByRole("link").all(),
    ...await quick.getByRole("link").all()]) targets.push(await target44(control));
  if (await summary.count()) {
    targets.push(await target44(summary));
    await summary.click();
    const endpoints = weather.locator("[data-preview-sun] button");
    await expect(endpoints).toHaveCount(2);
    for (const control of [direct, weather.getByRole("button", { name: "Play day preview" }),
      weather.getByRole("slider", { name: "Preview time in Frederick" }),
      ...await endpoints.all()]) targets.push(await target44(control));
    await summary.click();
    await expect(direct).not.toBeVisible();
  } else {
    await expect(weather.locator("[data-weather-state]")).toHaveAttribute("data-weather-state", /^(unavailable|safety-only)$/);
    targets.push(await target44(direct));
  }
  return targets;
}

test("Today shows a seasonal cover, weather strip and event choices before the guides at 390px", async ({ context, page, baseURL }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { evidence } = await prepare(context, page, baseURL, { recoverPicks: true });
  await todayReady(page);
  expect(await dashboardPhoto(page)).toBe(seasonalPanorama(new Date()));
  await expect(page.locator(`[data-today-place-lead][data-decision-id="${creekSlug}"]`)).toBeVisible();
  const picks = page.locator("#day-picks #whats-on");
  await expect(picks.locator("[data-today-section-heading] a")).toHaveText("All events");
  await expect(picks.getByText("Updating today's event picks", { exact: true })).toHaveCount(0);
  const current = picks.locator("ul article");
  const tomorrow = picks.locator('[aria-label="Tomorrow"] article');
  if (evidence.measurements.recoveredPicks) {
    await expect(current).toContainText("Evening rehearsal");
    await expect(tomorrow).toContainText("Matinee");
  }
  if (await current.count()) await expect(current).toBeVisible();
  else await expect(picks.getByRole("status")).toBeVisible();
  await expect(picks.locator("[data-events-weekend-calendar] a")).toHaveCount(4);
  await expect(page.locator("[data-daylight-scale] time")).toHaveCount(2);
  await expect(page.locator("[data-daylight-scale] button")).toHaveCount(0);
  await expect(page.locator("[data-preview-sun]")).not.toBeVisible();
  await expect(page.locator("details[data-today-transport]")).not.toHaveAttribute("open");
  const geometry = await page.evaluate(() => {
    const box = (selector: string) => { const r = document.querySelector(selector)!.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
    const weather = box("[data-today-weather]"), find = box('[data-surface-row="find"]'), entry = box("[data-today-header]");
    const photo = box("[data-today-cover] img"), discovery = box("[data-today-local-discovery]"), quick = box('[role="group"][aria-label="Quick needs"]');
    const events = box("#whats-on"), places = box('[aria-label="Places for your area"]');
    const news = box('section[aria-label="Local news"]'), explore = box('section[aria-labelledby="today-explore-heading"]');
    const nav = box('[data-bottom-nav-shell] nav[aria-label="Primary"]');
    const headsUp = document.querySelector('main section[aria-label="Heads up"]')?.getBoundingClientRect().height ?? 0;
    const optional = (selector: string) => document.querySelector(selector) ? box(selector) : null;
    return { scrollY, weather, find, entry, photo, picks: box("#day-picks"), discovery, outings: box("#local-outings"), events, places, news, explore, quick, nav, headsUp,
      area: box("[data-today-area-trigger]"), date: box("[data-today-dateline]"),
      cover: box("a[data-today-cover]"), title: box("[data-today-cover] strong"), board: box("#whats-on [data-today-section-heading]"),
      current: optional("#whats-on ul article"), tomorrow: optional('#whats-on [aria-label="Tomorrow"] article'),
      weekend: box("[data-events-weekend-calendar]"), saved: optional("#day-plan"), transit: box("details[data-today-transport]"),
      visiblePhoto: Math.max(0, Math.min(photo.bottom, nav.top) - Math.max(photo.top, entry.bottom)) };
  });
  evidence.measurements.arrival = geometry;
  expect(geometry.scrollY).toBe(0);
  expect(geometry.entry.bottom).toBeLessThanOrEqual(Math.min(geometry.area.top, geometry.date.top) + 1);
  expect(Math.max(geometry.area.bottom, geometry.date.bottom)).toBeLessThanOrEqual(geometry.cover.top + 1);
  expect(geometry.cover.top).toBeLessThanOrEqual(geometry.photo.top + 1);
  expect(geometry.photo.bottom).toBeLessThanOrEqual(geometry.title.top + 1);
  expect(geometry.title.bottom).toBeLessThanOrEqual(geometry.cover.bottom + 1);
  expect(geometry.cover.bottom).toBeLessThanOrEqual(geometry.weather.top + 1);
  expect(geometry.weather.bottom).toBeLessThanOrEqual(geometry.picks.top + 1);
  expect(geometry.picks.top).toBeLessThanOrEqual((geometry.saved ?? geometry.events).top + 1);
  if (geometry.saved) expect(geometry.saved.bottom).toBeLessThanOrEqual(geometry.events.top + 1);
  expect(geometry.events.top).toBeLessThanOrEqual(geometry.board.top + 1);
  let last = geometry.board;
  for (const next of [geometry.current, geometry.tomorrow, geometry.weekend, geometry.transit, geometry.discovery]) {
    if (!next) continue;
    expect(last.bottom).toBeLessThanOrEqual(next.top + 1);
    last = next;
  }
  expect(geometry.weather.top).toBeGreaterThanOrEqual(0);
  expect(geometry.find.bottom).toBeLessThanOrEqual(geometry.nav.top);
  expect(geometry.visiblePhoto, "a substantial decoded image is visible before the fixed tabs without scrolling").toBeGreaterThanOrEqual(120);
  // Active official alerts can displace the dashboard. Account for the
  // actual alert band while retaining a strict no-scroll arrival check.
  expect(geometry.board.bottom - geometry.headsUp).toBeLessThanOrEqual(geometry.nav.top + 1);
  expect(geometry.outings.bottom).toBeLessThanOrEqual(geometry.discovery.bottom + 1);
  const guides = page.locator("#local-outings");
  await expect(guides.getByRole("link")).toHaveCount(2);
  await guides.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
  const guideBox = (await guides.boundingBox())!;
  expect(guideBox.y).toBeGreaterThanOrEqual(geometry.entry.bottom - 1);
  expect(guideBox.y + guideBox.height).toBeLessThanOrEqual(geometry.nav.top + 1);
  evidence.measurements.guides = guideBox;
  await decoded(page.locator("[data-today-feature-photo] img"), walkingPhoto);
  // WebKit waits for an offscreen secondary landmark to approach the
  // viewport. Check its exact source after the no-scroll receipt above.
  const doorway = page.locator(`[data-today-geographic-place="${primarySlug}"]`);
  await expect(doorway).toHaveAttribute("data-photo-state", "loaded");
  await decoded(doorway.locator("img"), primaryPhoto.src);
  await expect(page.locator("[data-today-geographic-place]")).toHaveCount(2);
  await expect(page.locator("[data-today-discovery-credit]")).toHaveCount(0);
  await decoded(page.locator('[data-today-geographic-place="sophie-madigans-playground-frederick"] img'), secondDiscoveryPhoto.src);
  await expect(page.locator('[data-today-discovery-action="food"], [data-today-discovery-action="outside"]')).toHaveCount(2);
  await expect(page.locator("[data-today-discovery-grid]")).not.toHaveAttribute("data-local-businesses");
  expect(evidence.images).not.toContain("/place-photos/sabor-de-cuba-entrance-2018.jpg");
  expect(evidence.metadataReads).toEqual([]);
  expect(geometry.discovery.bottom).toBeLessThanOrEqual(geometry.places.top);
  expect(geometry.places.bottom).toBeLessThanOrEqual(geometry.news.top);
  await expect(page.locator('[aria-label="Places for your area"] > section:not([data-today-saved])')).toHaveCount(1);
  expect(geometry.news.bottom).toBeLessThanOrEqual(geometry.explore.top);
  expect(geometry.quick.top).toBeGreaterThanOrEqual(geometry.explore.top);
  const quick = page.getByRole("group", { name: "Quick needs", exact: true });
  await expect(quick).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Practical information", exact: true }).getByRole("group", { name: "Quick needs", exact: true })).toHaveCount(1);
  await expect(quick.getByRole("link")).toHaveCount(2);
  await expect(page.getByRole("group", { name: "Start here", exact: true }).getByRole("link")).toHaveCount(3);
  const targets = await todayTargets(page, quick);
  await attach(info, "arrival-photo-and-controls", { geometry, targets, widths: await assertWidth(page), proofBoundary: evidence.proofBoundary });
  expect(evidence.errors).toEqual([]);
  // Capture the arrival only after measured proof; resetting here cannot make
  // an offscreen image pass the no-scroll geometry assertion above.
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("today390-arrival-fixture.png") });
});

test("Today keeps the cover and calendar usable while folding and rotating a short screen", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 382, height: 580 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { evidence } = await prepare(context, page, baseURL, { recoverPicks: true });
  await todayReady(page);
  await dashboardPhoto(page);
  const board = page.locator("#day-picks [data-today-section-heading]");
  await expect(board.getByRole("link")).toHaveText("All events");
  for (const [width, height, columns] of [
    [382, 580, false], [594, 368, true], [951, 585, true],
    [669, 867, true], [385, 571, false], [382, 618, false],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate((columns) => {
      const rect = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const masthead = rect("[data-today-masthead]");
      const cover = rect("a[data-today-cover]");
      const photo = rect("[data-today-cover] img");
      const area = rect("[data-today-area-trigger]");
      const date = rect("[data-today-dateline]");
      const weather = rect("[data-today-weather]");
      const picks = rect("#day-picks");
      const agenda = rect("#day-picks [data-today-section-heading]");
      // The forecast is the real one. While an alert is in force it takes the
      // line on top and one more under the forecast: neither is the layout's.
      const said = document.querySelector("[data-weather-headline]")?.previousElementSibling?.getBoundingClientRect();
      const alerts = (document.querySelector('main section[aria-label="Heads up"]')?.getBoundingClientRect().height ?? 0)
        + (said ? weather.bottom - said.bottom : 0);
      const dock = document.querySelector('[data-bottom-nav-shell] nav[aria-label="Primary"]')?.getBoundingClientRect();
      const bottom = dock?.height ? dock.top : innerHeight;
      const beside = date.left >= area.right - 1 && date.top < area.bottom && date.bottom > area.top;
      return (beside || date.top >= area.bottom - 1)
        && Math.max(area.bottom, date.bottom) <= cover.top + 1
        && photo.top >= cover.top - 1 && photo.bottom <= cover.bottom + 1 && photo.height >= 120
        && cover.bottom <= weather.top + 1
        && Math.max(area.bottom, agenda.bottom) - alerts <= bottom + 1
        && (columns
          ? masthead.right <= picks.left && Math.abs(masthead.top - picks.top) <= 1
          : masthead.bottom <= picks.top + 1 && Math.abs(masthead.left - picks.left) <= 1);
    }, columns), { message: `Cover, area and calendar fit at ${width} × ${height}` }).toBe(true);
    await assertWidth(page);
  }
  // Exercise the same device's saved branch after all unpersonalized
  // arrivals. An unmatched local reference cannot fabricate a showtime.
  const plan = page.locator("#day-picks #day-plan");
  await expect(plan).toHaveCount(0);
  await page.evaluate(() => {
    const key = "fr:saved:v1";
    const newValue = JSON.stringify([{ type: "event", id: "fixture-outside-snapshot", saved_at: new Date().toISOString() }]);
    localStorage.setItem(key, newValue);
    window.dispatchEvent(new StorageEvent("storage", { key, newValue }));
  });
  const saved = plan.getByRole("link", { name: "See saved events", exact: true });
  await expect(saved).toHaveAttribute("href", "/my-radius");
  await expect(plan.locator("time")).toHaveCount(0);
  await expect.poll(() => plan.evaluate(node => {
    const events = document.querySelector("#whats-on")!;
    const weather = document.querySelector("[data-today-weather]")!;
    const saved = node.getBoundingClientRect();
    return Boolean(node.compareDocumentPosition(events) & Node.DOCUMENT_POSITION_FOLLOWING)
      && weather.getBoundingClientRect().bottom <= saved.top + 1
      && saved.bottom <= events.getBoundingClientRect().top + 1;
  }), { message: "My plan precedes the calendar in reading order and on screen" }).toBe(true);
  await target44(saved);
  await assertWidth(page);
  expect(evidence.errors).toEqual([]);
});

test("Daylight preview stays inside the forecast and never changes the current weather or transit", async ({ context, page, baseURL }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { evidence } = await prepare(context, page, baseURL);
  await todayReady(page);
  // The header and forecast can arrive in the first HTML. Wait for the
  // browser to bind the same county response before operating React controls.
  await expect(page.locator(`[data-today-place-lead][data-decision-id="${creekSlug}"]`)).toBeVisible();
  const cover = await dashboardPhoto(page);
  const transport = page.locator("details[data-today-transport]");
  const transit = transport.getByRole("link", { name: "Bus map & MARC trains" });
  await expect(transport).not.toHaveAttribute("open");
  await expect(transport.locator("summary")).toHaveText("Getting around");
  await transport.locator("summary").click();
  await expect(transit).toBeVisible();
  await expect(transit).toHaveAttribute("href", "/transit");
  await expect(transport.getByRole("link", { name: "Find parking" })).toHaveAttribute("href", "/parking");
  const routeLabel = await transit.innerText();
  const weather = page.locator("[data-today-weather] [data-weather-state]");
  const facts = weather.locator("[data-weather-stats]");
  const currentReading = await facts.innerText();
  const summary = weather.locator("[data-today-weather-summary]");
  const controls = weather.locator('[role="group"][aria-label="Preview today in Frederick"]');
  await expect(controls).not.toBeVisible();
  if (await weather.getAttribute("data-weather-state") !== "available") {
    await expect(summary).toHaveCount(0);
    await expect(controls).toHaveCount(0);
    await expect(weather.locator('a[href="/pulse?open=weather"]')).toBeVisible();
    await expect(facts.locator("[data-daylight-scale] time")).toHaveCount(2);
    info.annotations.push({ type: "coverage", description: "No forecast. Checked direct handoff, solar times and transit only." });
    expect(evidence.errors).toEqual([]);
    return;
  }
  await summary.click();
  await expect(controls).toBeVisible();
  const slider = controls.getByRole("slider");
  const phase = controls.locator("[data-day-phase]");
  const scenes = new Set<string>();
  for (const name of [/^Sunrise /, /^Sunset /]) {
    const action = controls.getByRole("button", { name });
    const time = await action.locator("time").innerText();
    await action.click();
    await expect(phase).toContainText("Preview");
    await expect(controls.locator("time").first()).toHaveText(time);
    scenes.add(await dashboardPhoto(page));
  }
  expect(scenes.size).toBe(2);
  await slider.fill("0");
  await expect(slider).toHaveAttribute("aria-valuetext", /^12:00\s*AM E[SD]T$/);
  await controls.getByRole("button", { name: "Play day preview" }).click();
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(0);
  await controls.getByRole("button", { name: "Pause day preview" }).click();
  await expect(controls.getByRole("button", { name: "Play day preview" })).toBeVisible();
  expect(await facts.innerText()).toBe(currentReading);
  expect(await transit.innerText()).toBe(routeLabel);
  await expect(transit).toHaveAttribute("href", "/transit");
  await controls.getByRole("button", { name: "Return to now" }).click();
  await expect(phase).not.toContainText("Preview");
  await expect(controls.getByRole("button", { name: "Return to now" })).toHaveCount(0);
  expect(await dashboardPhoto(page)).toBe(cover);
  await slider.fill("0");
  await expect(phase).toContainText("Preview");
  await summary.click();
  await expect(controls).not.toBeVisible();
  expect(await dashboardPhoto(page)).toBe(cover);
  await summary.click();
  await expect(phase).not.toContainText("Preview");
  expect(evidence.errors).toEqual([]);
});

test("Today retains the photo and 44px controls within one native scroll at 320px and 200% root text", async ({ context, page, baseURL }, info) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 320, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { evidence } = await prepare(context, page, baseURL);
  await todayReady(page);
  await dashboardPhoto(page);
  const hours = page.getByRole("group", { name: "Start here", exact: true })
    .getByRole("link", { name: "Open now", exact: true });
  await expect(hours).toHaveAccessibleDescription("Places by their listed hours");
  const outing = page.getByRole("group", { name: "Start here", exact: true })
    .getByRole("link", { name: "Plan a few hours", exact: true });
  const textProbes = [
    { name: "Date", control: page.locator("[data-today-dateline]") },
    { name: "Area heading", control: todayArea(page).locator("h1 > span") },
    { name: "Cover title", control: page.locator("a[data-today-cover] strong") },
    { name: "Cover detail", control: page.locator("a[data-today-cover] small") },
    { name: "Quick action title", control: hours.getByText("Open now", { exact: true }) },
    { name: "Outing action title", control: outing.getByText("Plan a few hours", { exact: true }) },
  ];
  const text = async () => Promise.all(textProbes.map(async ({ name, control }) => ({
    name, px: await control.evaluate((node) => parseFloat(getComputedStyle(node).fontSize)),
  })));
  const rootText = () => page.evaluate(() => ({
    px: parseFloat(getComputedStyle(document.documentElement).fontSize),
    declared: document.documentElement.style.fontSize,
  }));
  const baselineSamples: unknown[] = [];
  const growthSamples: unknown[] = [];
  const readiness = { baselineSamples, growthSamples };
  evidence.measurements.textReadiness = readiness;
  // The root must be the original16px before recording the actual control
  // baseline. Two real paints also settle WebKit's container-relative labels.
  let normal = await text();
  let previousBaseline = "";
  let stableBaseline = 0;
  await expect.poll(async () => {
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const root = await rootText();
    normal = await text();
    baselineSamples.push({ root, controls: normal });
    const key = JSON.stringify({ root, normal });
    stableBaseline = key === previousBaseline ? stableBaseline + 1 : 0;
    previousBaseline = key;
    return root.px === 16 && stableBaseline >= 1;
  }, { message: "The actual16px root and control text settle before recording a100% baseline" }).toBe(true);
  // The area picker and date precede a separate linked photograph and caption.
  expect(normal, "Actual visible labels at the default 16px root").toEqual([
    { name: "Date", px: 14 },
    { name: "Area heading", px: 16 },
    { name: "Cover title", px: 30 },
    { name: "Cover detail", px: 14 },
    { name: "Quick action title", px: 14 },
    { name: "Outing action title", px: 14 },
  ]);
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await page.evaluate(() => document.fonts.ready);
  let enlarged = await text();
  try {
    // fonts.ready does not establish container-query/layout readiness. Require
    // the actual computed root and every visible label size before any
    // enlarged geometry is accepted; do not override those label sizes.
    await expect.poll(async () => {
      const root = await rootText();
      enlarged = await text();
      growthSamples.push({ root, controls: enlarged });
      return root.px === 32 && normal.every((before, index) => Math.abs(enlarged[index].px / before.px - 2) < 0.005);
    }, { message: "The real32px root and every control's actual2x reading size must render" }).toBe(true);
    normal.forEach((before, index) => expect(enlarged[index].px / before.px, before.name).toBeCloseTo(2, 2));
    for (const { name, control } of textProbes) {
      await expect(control, name).toBeVisible();
      const fit = await control.evaluate(label => {
        const range = document.createRange();
        range.selectNodeContents(label);
        const lines = Array.from(range.getClientRects()).filter(rect => rect.width > 0 && rect.height > 0);
        const owner = (label.closest("summary, a") ?? label).getBoundingClientRect();
        const insideOwner = lines.every(line => line.left >= owner.left - 1 && line.right <= owner.right + 1);
        for (let box: Element | null = label; box && box !== document.body; box = box.parentElement) {
          const style = getComputedStyle(box), bounds = box.getBoundingClientRect();
          const clipsX = /^(hidden|clip|scroll|auto)$/.test(style.overflowX);
          const clipsY = /^(hidden|clip|scroll|auto)$/.test(style.overflowY);
          if (lines.some(line => (clipsX && (line.left < bounds.left - 1 || line.right > bounds.right + 1))
            || (clipsY && (line.top < bounds.top - 1 || line.bottom > bounds.bottom + 1)))) return false;
        }
        return lines.length > 0 && insideOwner;
      });
      expect(fit, `${name} shows its full text at 200%`).toBe(true);
    }
  } finally {
    await attach(info, "text-growth-readiness", readiness);
  }
  expect(await page.evaluate(() => {
    const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const area = rect("[data-today-area-trigger]"), date = rect("[data-today-dateline]");
    const cover = rect("a[data-today-cover]"), photo = rect("[data-today-cover] img");
    const title = rect("[data-today-cover] strong"), detail = rect("[data-today-cover] small");
    const arrow = rect("[data-today-cover] svg"), weather = rect("[data-today-weather]");
    return date.top >= area.bottom - 1 && date.bottom <= cover.top + 1
      && photo.bottom <= title.top + 1 && title.bottom <= detail.top + 1
      && detail.bottom <= arrow.top + 1 && arrow.bottom <= cover.bottom + 1
      && cover.bottom <= weather.top + 1 && weather.bottom <= rect("#day-picks").top + 1;
  }), "At double text the date, photo, caption and weather stack without collisions").toBe(true);
  const samples: Array<{ scrollY: number; distance: number; visiblePhoto: number; top: number; bottom: number }> = [];
  const startY = await page.evaluate(() => scrollY);
  expect(startY).toBe(0);
  expect(await page.evaluate(() => document.activeElement === document.body || document.activeElement === document.documentElement)).toBe(true);
  const read = () => page.evaluate((start) => {
    const photo = document.querySelector("[data-today-cover] img")!.getBoundingClientRect();
    const nav = document.querySelector('[data-bottom-nav-shell] nav[aria-label="Primary"]')!.getBoundingClientRect();
    const header = document.querySelector("[data-today-header]")!.getBoundingClientRect();
    return { scrollY, distance: scrollY - start, top: photo.top, bottom: photo.bottom,
      visiblePhoto: Math.max(0, Math.min(photo.bottom, nav.top) - Math.max(photo.top, header.bottom)) };
  }, startY);
  let current = await read();
  samples.push(current);
  let keyPresses = 0;
  const settleSamples: Array<{ key: number; scrollY: number }> = [];
  const receipt = { normal, enlarged,
    mechanism: "Declared200% root text; actual computed date/area/cover/quick text doubles. Each native ArrowDown settles before the next; no geometry override or browser zoom.",
    nativeInput: "ArrowDown", targetFocusOrScrollUsedForPhotoBudget: false,
    maxKeyPresses: 32, scrollBudget: 844, samples, settleSamples,
    keyPresses: 0, targets: [] as unknown[],
  };
  evidence.measurements.enlarged = receipt;
  try {
  while (current.visiblePhoto < 120 && keyPresses < 32) {
    await page.keyboard.press("ArrowDown", { delay: 30 });
    keyPresses += 1;
    // WebKit's native keyboard scroll can still be easing after two paints:
    // the preserved first trace sampled only377px from32 interrupted steps.
    // Observe real scroll position settling before sending the next key. Keep
    // the original32-key,844px and120px proof limits unchanged.
    let previousY = await page.evaluate(() => scrollY);
    let stableSamples = 0;
    await expect.poll(async () => {
      const y = await page.evaluate(() => scrollY);
      settleSamples.push({ key: keyPresses, scrollY: y });
      stableSamples = Math.abs(y - previousY) < 0.5 ? stableSamples + 1 : 0;
      previousY = y;
      return stableSamples >= 3;
    }, { timeout: 1_000, intervals: [50], message: "The actual native ArrowDown scroll settles before the next key" }).toBe(true);
    current = await read();
    samples.push(current);
    receipt.keyPresses = keyPresses;
    expect(current.distance).toBeGreaterThanOrEqual(0);
    expect(current.distance).toBeLessThanOrEqual(844);
  }
  expect(current.visiblePhoto, "the actual photograph clears header and tabs after ordinary bounded scrolling").toBeGreaterThanOrEqual(120);
  await page.screenshot({ path: info.outputPath("today320-enlarged-native-scroll-fixture.png") });
  const quick = page.getByRole("group", { name: "Quick needs", exact: true });
  await expect(quick.getByRole("link")).toHaveCount(2);
  await expect(page.getByRole("group", { name: "Start here", exact: true }).getByRole("link")).toHaveCount(3);
  receipt.targets = await todayTargets(page, quick);
  const guide = page.locator("[data-today-feature-photo] img");
  await guide.scrollIntoViewIfNeeded();
  await decoded(guide, walkingPhoto);
  await assertWidth(page);
  expect(evidence.errors).toEqual([]);
  } finally {
    receipt.keyPresses = keyPresses;
    await attach(info, "enlarged-reading-and-native-scroll", receipt);
  }
});

test("Today keeps Brunswick facts and actions through a scope round trip without hydrating unreviewed imagery", async ({ browser, context, page, baseURL }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const healthy = await prepare(context, page, baseURL);
  await todayReady(page);
  const countyPhoto = (target: Page) => target.locator(`[data-today-geographic-place="${primarySlug}"] img`);
  await countyPhoto(page).scrollIntoViewIfNeeded();
  await decoded(countyPhoto(page), primaryPhoto.src);
  const cardForLock = (targetPage: Page) => targetPage.locator("article[data-today-place-preview]")
    .filter({ has: targetPage.locator(`[data-today-place-lead][data-decision-id="${lockSlug}"]`) });
  const lockCard = cardForLock(page);
  await chooseTodayArea(page, "town:brunswick");
  await expect(page.getByTestId("today-scope-status")).toContainText("Brunswick picks · Weather for the whole county");
  await expect(page.locator("[data-today-geographic-place]")).toHaveCount(1);
  const scopedDiscovery = page.locator(`[data-today-geographic-place="${lockSlug}"]`);
  await expect(scopedDiscovery).toHaveAttribute("data-photo-state", "loaded");
  await decoded(scopedDiscovery.locator("img"), lockPhoto.src);
  await expect(lockCard).toHaveCount(1);
  await expect(lockCard.locator("img")).toHaveCount(0);
  await expect(lockCard).toHaveAttribute("data-has-photo", "false");
  await expect(lockCard).toContainText(lock.name);
  await expect(lockCard.locator(".place-card-photo-credit")).toHaveCount(0);
  await target44(lockCard.getByRole("link", { name: `Map: ${lock.name}`, exact: true }));
  // This independently accepted landmark can illustrate discovery. It does
  // not authorize a photo on the unreviewed live recommendation beside it.
  expect(healthy.evidence.images).toContain(lockPhoto.src);
  expect(healthy.evidence.metadataReads).toEqual([]);
  await expect(lockCard).not.toContainText("Carroll Creek");
  await chooseTodayArea(page, "county");
  await expect(lockCard).toHaveCount(0);
  const restoredPhoto = page.locator(`[data-today-geographic-place="${primarySlug}"]`);
  await restoredPhoto.scrollIntoViewIfNeeded();
  await expect(restoredPhoto).toHaveAttribute("data-photo-state", "loaded");
  await attach(info, "unreviewed-town-photo-held-roundtrip", { heldSource: lockPhoto.src, slug: lockSlug,
    appearanceReview: "absent", sequence: ["county", "brunswick", "county"],
    wantScopes: healthy.evidence.wantScopes, widths: await assertWidth(page) });
  expect(healthy.evidence.errors).toEqual([]);

  // A fresh context keeps the recommendation's appearance hold. A separate
  // scenic discovery card has an accepted landmark source; its actual1x1
  // transport failure must not leak into or decorate the live recommendation.
  const environment = await page.evaluate(() => ({ userAgent: navigator.userAgent, deviceScaleFactor: devicePixelRatio }));
  const fresh = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 },
    ...environment, isMobile: true, hasTouch: true, reducedMotion: "reduce", colorScheme: "light",
    bypassCSP: true, serviceWorkers: "block" });
  const failurePage = await fresh.newPage();
  const failure = await prepare(fresh, failurePage, baseURL);
  failure.failLock();
  try {
    await todayReady(failurePage);
    await countyPhoto(failurePage).scrollIntoViewIfNeeded();
    await decoded(countyPhoto(failurePage), primaryPhoto.src);
    await chooseTodayArea(failurePage, "town:brunswick");
    await expect(failurePage.getByTestId("today-scope-status")).toContainText("Brunswick picks · Weather for the whole county");
    const failedCard = cardForLock(failurePage);
    await expect(failedCard).toHaveCount(1);
    await expect.poll(() => failure.evidence.failedImages.includes(lockPhoto.src)).toBe(true);
    expect(failure.evidence.images).toContain(lockPhoto.src);
    expect(failure.evidence.metadataReads).toEqual([]);
    await expect(failedCard).toHaveAttribute("data-has-photo", "false");
    await expect(failedCard.locator("img")).toHaveCount(0);
    await expect(failedCard.locator(".place-card-photo-credit")).toHaveCount(0);
    await expect(failedCard).toContainText("Hours not confirmed");
    await expect(failedCard).toContainText("Brunswick");
    await expect(failedCard).not.toContainText("Carroll Creek");
    await expect(failurePage.locator("[data-today-geographic-place]")).toHaveCount(1);
    const failedDiscovery = failurePage.locator(`[data-today-geographic-place="${lockSlug}"]`);
    await expect(failedDiscovery).toHaveAttribute("data-photo-state", "failed");
    await expect(failedDiscovery.locator("img")).toHaveCount(0);
    await expect(failedDiscovery).toContainText("Brunswick");
    await expect(failedCard.getByRole("link", { name: `Map: ${lock.name}`, exact: true })).toHaveAttribute("href", new RegExp(`place=${lockSlug}.*in=brunswick`));
    await assertWidth(failurePage);
    expect(failure.evidence.errors).toEqual([]);
  } finally {
    await attach(info, "fresh-unreviewed-town-photo-held", { ...failure.evidence,
      sequence: ["county", "brunswick"], freshIsolatedContext: true,
      imageTransportFailureClaim: "Separate accepted landmark discovery1x1; recommendation image remains unrequested", heldSource: lockPhoto.src });
    await fresh.close();
  }
});

test("Today keeps exact local discovery and scoped tasks after its owner-approved photograph fails", async ({ context, page, baseURL }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { evidence } = await prepare(context, page, baseURL, { failDiscovery: true });
  await todayReady(page);
  const doorway = page.locator(`[data-today-geographic-place="${primarySlug}"]`);
  await doorway.scrollIntoViewIfNeeded();
  await expect(doorway).toHaveAttribute("data-photo-state", "failed");
  await expect(doorway.locator("figure, img")).toHaveCount(0);
  await expect(doorway).toHaveAttribute("href", `/places/${primarySlug}?${new URLSearchParams({ in: "county", returnTo: "/today?in=county" })}`);
  await expect(doorway).toContainText("Baker Park Carillon");
  await expect(doorway).toContainText("Frederick");
  await expect(doorway).not.toContainText(/open now|safe now|current conditions/i);
  const target = await target44(doorway);
  const taskTargets = [];
  for (const kind of ["food", "outside"]) {
    const task = page.locator(`[data-today-discovery-action="${kind}"]`);
    await expect(task).toHaveAttribute("href", `/nearby?${new URLSearchParams({ c: kind, in: "county", returnTo: "/today?in=county" })}`);
    taskTargets.push(await target44(task));
  }
  await decoded(page.locator('[data-today-geographic-place="sophie-madigans-playground-frederick"] img'), secondDiscoveryPhoto.src);
  await attach(info, "honest-local-discovery-photo-failure", { target, taskTargets, failedSource: primaryPhoto.src, widths: await assertWidth(page) });
  expect(evidence.errors).toEqual([]);
});

const foodOrigin = "/today?in=brunswick&intent=coffee#find-radius";

test.describe("Today food discovery before hydration", () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });

  test("an early tap opens scoped food and native Back restores the original section", async ({ context, page, baseURL }) => {
    await prepare(context, page, baseURL);
    await page.goto(foodOrigin, { waitUntil: "commit" });
    await page.getByRole("link", { name: "Eat & drink", exact: true }).tap();
    await expect(page).toHaveURL(url => {
      const origin = new URL(url.searchParams.get("returnTo") ?? "/", url.origin);
      return url.pathname === "/nearby" && url.searchParams.get("c") === "food" &&
        url.searchParams.get("in") === "brunswick" && !url.searchParams.has("facet") &&
        origin.pathname === "/today" && origin.search === "?in=brunswick&intent=coffee";
    });
    await page.goBack({ waitUntil: "commit" });
    await expect(page).toHaveURL(new URL(foodOrigin, baseURL).href);
    await expect(page.locator("#find-radius:target")).toBeVisible();
  });
});

test("Today food discovery preserves the town, intent and native Back location", async ({ context, page, baseURL }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { evidence } = await prepare(context, page, baseURL);
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: {
      getCurrentPosition: () => { throw new Error("An explicit town must not request geolocation."); },
      watchPosition: () => { throw new Error("An explicit town must not watch geolocation."); },
    } });
  });
  const origin = foodOrigin;
  await todayReady(page, origin);
  const action = page.locator('[data-today-discovery-action="food"]');
  await expect(action).toHaveAccessibleName("Eat & drink");
  const named = page.locator("[data-today-geographic-place]");
  await expect(named).toHaveCount(1);
  await expect(named).toHaveAttribute("data-today-geographic-place", lockSlug);
  await decoded(named.locator("img"), lockPhoto.src);
  // Only the browser receives the fragment. A decoded image can precede the
  // client update that adds it to the link's returnTo.
  const destination = `/nearby?${new URLSearchParams({ c: "food", in: "brunswick", returnTo: origin })}`;
  await expect(action).toHaveAttribute("href", destination);
  await action.tap();
  await expect(page).toHaveURL(url => url.pathname === "/nearby" && url.searchParams.get("c") === "food" &&
    url.searchParams.get("in") === "brunswick" && !url.searchParams.has("facet") && url.searchParams.get("returnTo") === origin);
  await page.goBack({ waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(url => `${url.pathname}${url.search}${url.hash}` === origin);
  await expect(page.locator('[data-today-discovery-action="food"]')).toBeVisible();
  await expect(page.locator("[data-today-geographic-place]")).toHaveCount(1);
  await expect(page.locator("[data-today-local-discovery]")).not.toContainText(/Sophie|Carillon|Find pizza/);
  expect(evidence.errors).toEqual([]);
  await attach(info, "food-scope-back-continuity", { origin, destination, localPhoto: lockPhoto.src, widths: await assertWidth(page) });
});

test("Map makes the exact owned image prominent before metadata and keeps real Details Back focus at 320px", async ({ context, page, baseURL }, info) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const boundary = await prepare(context, page, baseURL, { map: true, holdMetadata: true });
  try {
    await page.goto(mapPath, { waitUntil: "domcontentloaded" });
    await expect(page.locator('[data-spatial-instrument="active"]')).toBeVisible({ timeout: 15_000 });
    const spatialSheet = page.locator("[data-spatial-bottom-sheet]");
    await expect(spatialSheet).toBeVisible();
    const row = spatialSheet.locator(`[data-spatial-venue-row="${creekSlug}"]`);
    await expect(row).toBeVisible();
    await row.click();
    const card = spatialSheet.locator(`[data-spatial-selected-venue="${creekSlug}"]`);
    await expect(card).toBeVisible();
    const image = card.locator('img[data-spatial-photo-source="owned"]');
    await decoded(image, creekPhoto.src);
    await expect(image).toHaveAttribute("data-spatial-photo-state", "ready");
    const geometry = await card.evaluate((element) => {
      const box = (node: Element) => { const r = node.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, width: r.width, height: r.height, left: r.left, right: r.right }; };
      return { card: box(element), photo: box(element.querySelector("[data-spatial-selected-photo]")!), viewport: { width: innerWidth, height: innerHeight }, scrollHeight: element.scrollHeight, clientHeight: element.clientHeight };
    });
    boundary.evidence.measurements.map = geometry;
    expect(geometry.photo.width).toBeGreaterThanOrEqual(geometry.card.width * 0.85);
    expect(geometry.photo.height).toBeGreaterThanOrEqual(104);
    expect(geometry.photo.height).toBeLessThanOrEqual(160);
    expect(geometry.card.left).toBeGreaterThanOrEqual(0);
    expect(geometry.card.right).toBeLessThanOrEqual(320);
    await page.screenshot({ path: info.outputPath("map320-owned-photo-metadata-pending-fixture.png") });
    const targets = [];
    for (const control of [
      card.getByRole("button", { name: "Clear selected venue", exact: true }),
      card.getByRole("button", { name: "Details", exact: true }),
      card.getByRole("link", { name: "Open Guide", exact: true }),
      card.getByRole("link", { name: `Directions to ${creek.name}`, exact: true }),
      card.locator(`button[data-save-ref="place:${creekSlug}"]`),
      card.getByRole("button", { name: /^(?:Loop|In Loop)$/ }),
    ]) targets.push(await target44(control));
    boundary.releaseMetadata();
    const selectedUrl = page.url();
    const details = card.getByRole("button", { name: "Details", exact: true });
    for (const method of ["Close", "Escape", "Back"] as const) {
      // Do not pre-focus this opener. Safari must capture the real pointer
      // trigger; Close/Escape/Back must restore that actual same control.
      await details.scrollIntoViewIfNeeded();
      await details.click();
      const dialog = page.getByRole("dialog", { name: creek.name, exact: true });
      await expect(dialog).toBeVisible();
      if (method === "Close") await dialog.getByRole("button", { name: "Close place details", exact: true }).click();
      else if (method === "Escape") await page.keyboard.press("Escape");
      else await page.goBack();
      await expect(dialog).toHaveCount(0);
      await expect(page).toHaveURL(selectedUrl);
      await expect(details).toBeFocused();
      await decoded(image, creekPhoto.src);
    }
    await page.goBack();
    await expect(card).toHaveCount(0);
    await expect(row).toBeVisible();
    await expect(page).toHaveURL(new URL(mapPath, baseURL).href);
    await expect(spatialSheet.getByRole("link", { name: "Back to search results", exact: true })).toHaveAttribute("href", returnTo);
    await attach(info, "map-owned-photo-and-native-history", { geometry, targets, widths: await assertWidth(page), selectedUrl, preserved: ["q", "in", "c", "show", "layers", "returnTo"], mapProof: "Actual unified SpatialInstrumentOverlay with WebGL-unavailable recovery. Camera URL continuity is not painted-basemap/camera evidence.", scriptedOpenerFocus: false });
    expect(boundary.evidence.errors).toEqual([]);
  } finally {
    boundary.releaseMetadata();
  }
});


const coldSelectedMapPath = `/map?${new URLSearchParams({ in: "frederick", q: creek.name,
  place: creekSlug, c: "-77.4100,39.4150,12.4", layers: "parks", show: "transit" })}`;

async function reloadContinuityState(page: Page) {
  return page.evaluate(() => ({
    url: location.href,
    selectedSlugs: [...document.querySelectorAll("[data-spatial-bottom-sheet] [data-spatial-selected-venue]")].map((node) => node.getAttribute("data-spatial-selected-venue")),
    saved: JSON.parse(localStorage.getItem("fr:saved:v1") ?? "[]"),
    webglState: document.querySelector("[data-sovereign-webgl-map]")?.getAttribute("data-sovereign-webgl-map") ?? null,
    activeElement: document.activeElement?.outerHTML.slice(0, 500),
  }));
}

test("Map preserves a cold scoped URL selection and anonymous Save across reload", async ({ context, page, baseURL }, info) => {
  test.setTimeout(45_000);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const boundary = await prepare(context, page, baseURL, { map: true });
  const phases: unknown[] = [];
  boundary.evidence.measurements.reloadContinuity = phases;
  try {
    await page.goto(coldSelectedMapPath, { waitUntil: "domcontentloaded" });
    await expect(page.locator('[data-spatial-instrument="active"]')).toBeVisible({ timeout: 15_000 });
    const spatialSheet = page.locator("[data-spatial-bottom-sheet]");
    const card = spatialSheet.locator(`[data-spatial-selected-venue="${creekSlug}"]`);
    await expect(card).toBeVisible();
    const image = card.locator('img[data-spatial-photo-source="owned"]');
    await decoded(image, creekPhoto.src);
    await expect(page).toHaveURL(new URL(coldSelectedMapPath, baseURL).href);
    phases.push({ name: "cold selected URL", state: await reloadContinuityState(page) });
    const save = card.locator(`button[data-save-ref="place:${creekSlug}"]`);
    await save.scrollIntoViewIfNeeded();
    await save.click();
    await expect(save).toHaveAttribute("aria-pressed", "true");
    expect((await reloadContinuityState(page)).saved).toEqual([{ type: "place", id: creekSlug, saved_at: expect.any(String) }]);
    phases.push({ name: "actual anonymous Save before reload", state: await reloadContinuityState(page) });
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(new URL(coldSelectedMapPath, baseURL).href);
    await expect(card.locator(`button[data-save-ref="place:${creekSlug}"]`)).toHaveAttribute("aria-pressed", "true");
    expect((await reloadContinuityState(page)).saved).toEqual([{ type: "place", id: creekSlug, saved_at: expect.any(String) }]);
    await decoded(card.locator('img[data-spatial-photo-source="owned"]'), creekPhoto.src);
    await assertWidth(page);
    expect(boundary.evidence.errors).toEqual([]);
  } finally {
    phases.push({ name: "final actual state", state: await reloadContinuityState(page) });
    await attach(info, "map-scoped-search-save-reload", { phases,
      proofBoundary: "Unified spatial overlay URL selection and local Save persistence with WebGL unavailable; no painted-map, live recommendation or provider claim." });
  }
});

test("Map dismisses the URL-selected place cleanly and clearing search reveals sibling places", async ({ context, page, baseURL }, info) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const boundary = await prepare(context, page, baseURL, { map: true });
  const phases: unknown[] = [];
  boundary.evidence.measurements.settledSearchControl = phases;
  try {
    await page.goto(coldSelectedMapPath, { waitUntil: "domcontentloaded" });
    await expect(page.locator('[data-spatial-instrument="active"]')).toBeVisible({ timeout: 15_000 });
    const spatialSheet = page.locator("[data-spatial-bottom-sheet]");
    const card = spatialSheet.locator(`[data-spatial-selected-venue="${creekSlug}"]`);
    await expect(card).toBeVisible();
    phases.push({ name: "valid selected place on arrival", state: await reloadContinuityState(page) });
    await card.getByRole("button", { name: "Clear selected venue", exact: true }).click();
    await expect(card).toHaveCount(0);
    const dismissed = new URL(coldSelectedMapPath, baseURL);
    dismissed.searchParams.delete("place");
    await expect(page).toHaveURL(dismissed.href);
    const current = new URL(page.url());
    for (const key of ["in", "q", "c", "layers", "show"]) expect(current.searchParams.get(key)).toBe(new URL(coldSelectedMapPath, baseURL).searchParams.get(key));
    await spatialSheet.getByRole("button", { name: "Clear search filter", exact: true }).click();
    await expect(spatialSheet.locator(`[data-spatial-venue-row="${otherMapPlace.slug}"]`)).toBeVisible();
    expect(boundary.evidence.errors).toEqual([]);
  } finally {
    phases.push({ name: "final actual state", state: await reloadContinuityState(page) });
    await attach(info, "map-settled-scoped-search-nonmatch", { phases });
  }
});

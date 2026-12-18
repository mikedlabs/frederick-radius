import { resolve } from "node:path";
import { writeFile } from "node:fs/promises";
import { expect, test, type BrowserContext, type Locator, type Page, type TestInfo } from "@playwright/test";
import type { EventWithMeta } from "../src/lib/loaders/events";
import { easternWallToUtcISO } from "../src/lib/tz";
import { buildHorizonBounds } from "../src/lib/eventHorizon";
import { isConfirmedLiveEvent } from "../src/lib/events/decision-verification";
import { eventCredit } from "../src/lib/events/source-label";
import { sentinelSafeEndISO } from "./sentinelSafeEventEnd";
import { eventCardVisual } from "../src/components/event/eventVisuals";
import { dismissReturnBridge, emptyReturnBridgeState, RETURN_BRIDGE_STORAGE_KEY } from "../src/lib/return-bridge";

/**
 * Two deliberately different proof modes share the real production components.
 * Default: declared fictional HTTP DTOs exercise narrow screens and device state
 * without credentials, provider calls, or an injected success detail document.
 * PW_VISUAL_DISCOVERY_LIVE=1: no event DTO is replaced. A currently published,
 * illustrated event must complete the actual detail / Saved / directions loop.
 * A local fixture pass is never evidence that the production catalog is current.
 */
const LIVE = process.env.PW_VISUAL_DISCOVERY_LIVE === "1";
const SAVED_KEY = "fr:saved:v1";
const FAIR_VENUE = "frederick-fairgrounds-home-of-the-great-frederick-fair-frederick";
const FAIR_IMAGE = "/images/fair/fairgrounds-night-mike-d-1920.jpg";
const MCCURDY_IMAGE = "/images/seasons/spring/aerial-view-baseball-field.jpg";
const TODAY_PATH = "/today?in=frederick";
const EVENTS_PATH = "/events?in=frederick&lens=today&sort=recommended";

// Live HTTPS verification must exercise the real production security policy.
// The local compiled fixture server retains its HTTP-only transport allowance.
test.use({ isMobile: true, hasTouch: true, serviceWorkers: "block", bypassCSP: !LIVE });

type RuntimeEvidence = { errors: string[]; consoleErrors: string[]; failedRequests: Array<{ url: string; error: string | null }>; blocked: string[]; eventReads: string[]; savedReads: number; todayReads: number; todayScopes: Array<string | null>; localHttpCspAdjusted: boolean };
const runtimeByPage = new WeakMap<Page, RuntimeEvidence>();

test.afterEach(async ({ page }, info) => {
  const evidence = runtimeByPage.get(page);
  if (!evidence) return;
  const path = info.outputPath("browser-runtime.json");
  await writeFile(path, JSON.stringify(evidence, null, 2));
  await info.attach("browser-runtime", { path, contentType: "application/json" });
});

function offlineEvents(): EventWithMeta[] {
  const instant = Date.now();
  const firstSeen = new Date(instant - 86_400_000).toISOString();
  const verified = new Date(instant).toISOString();
  const event = (slug: string, title: string, venue: string, place: string, category: string, offset: number): EventWithMeta => {
    const startsAt = new Date(instant - 15 * 60_000 + offset).toISOString();
    return {
    slug, title, description: "Declared fictional mobile acceptance fixture. This is not a public event listing.",
    starts_at: startsAt, ends_at: sentinelSafeEndISO(startsAt, instant + 3 * 3_600_000),
    timezone: "America/New_York", venue_name: venue, venue_place_slug: place, address: "Fictional event at a real venue for component acceptance only",
    geom: { lat: 39.407, lng: -77.4 }, municipality: "frederick", municipality_name: "Frederick",
    category, category_name: category === "arts" ? "Arts & culture" : "Sports & recreation", audience: [], is_free: false,
    price_text: "$12 fixture admission", attendance_mode: "physical", geo_confidence: "venue_match", source: "manual",
    source_id: slug, source_url: `https://example.test/declared-offline-fixtures/${slug}`, confidence: "curated",
    license: "Fictional test facts only; existing owned photographs identify their real venues.", first_seen_at: firstSeen, last_verified_at: verified,
    is_verified: true, status: "scheduled",
  };
  };
  return [
    event("offline-discovery-fairgrounds", "Offline layout fixture at the Fairgrounds", "Frederick Fairgrounds", FAIR_VENUE, "arts", 0),
    event("offline-discovery-mccurdy", "Offline layout fixture at McCurdy Field", "McCurdy Field", "mccurdy-field", "sports", 60_000),
    // Earlier low-quality venue evidence must not take the prime visual slot.
    { ...event("offline-discovery-generic", "Offline broad-location fixture", "Frederick County", "", "arts", -60_000), geom: { lat: 39.4, lng: -77.4 }, geo_confidence: "area" },
  ];
}

function todayAndTomorrowFixtures() {
  const [today, next] = offlineEvents();
  const { next24 } = buildHorizonBounds(new Date());
  return [today, {
    ...next,
    starts_at: new Date(next24 + 14 * 3_600_000).toISOString(),
    ends_at: new Date(next24 + 16 * 3_600_000).toISOString(),
  }];
}

async function prepare(context: BrowserContext, page: Page, baseURL: string | undefined, fixtures?: EventWithMeta[], imageFailure = false, sameDay = false) {
  const origin = new URL(process.env.PW_VISUAL_DISCOVERY_ORIGIN ?? baseURL ?? "http://localhost:3010");
  const evidence: RuntimeEvidence = { errors: [], consoleErrors: [], failedRequests: [], blocked: [], eventReads: [], savedReads: 0, todayReads: 0, todayScopes: [], localHttpCspAdjusted: false };
  const localWebKit = !LIVE && context.browser()?.browserType().name() === "webkit"
    && origin.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
  runtimeByPage.set(page, evidence);
  const observe = (opened: Page) => {
    opened.on("pageerror", (error) => evidence.errors.push(error.message));
    opened.on("console", (message) => { if (message.type() === "error") evidence.consoleErrors.push(message.text()); });
  };
  context.on("page", observe);
  observe(page);
  context.on("requestfailed", (request) => { const url = new URL(request.url()); evidence.failedRequests.push({ url: `${url.origin}${url.pathname}`, error: request.failure()?.errorText ?? null }); });
  await context.addCookies([{ name: "fr_onboarded", value: "1", domain: origin.hostname, path: "/" }]);
  await context.addInitScript(({ key, bridge, appOrigin }) => {
    // Directions may open a blocked foreign/opaque document. Only initialize
    // Radius storage on the actual app origin; retain all real page errors.
    if (location.origin !== appOrigin) return;
    if (localStorage.getItem("fr:saved:v1") === null) localStorage.setItem("fr:saved:v1", "[]");
    localStorage.setItem("fr_map_location_intro_v1", "dismissed");
    localStorage.setItem(key, JSON.stringify(bridge));
  }, { key: RETURN_BRIDGE_STORAGE_KEY, bridge: dismissReturnBridge(emptyReturnBridgeState()), appOrigin: origin.origin });
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin.origin) { evidence.blocked.push(`${request.method()} ${url.origin}${url.pathname}`); return route.abort(); }
    if (localWebKit && request.isNavigationRequest() && request.resourceType() === "document") {
      // WebKit upgrades local HTTP scripts to unavailable HTTPS even with
      // bypassCSP. The startup trace establishes this transport-only failure.
      // Retain the real HTML and every other directive. Live HTTPS tests never
      // enter this branch, and production security configuration is unchanged.
      const response = await route.fetch();
      const headers = response.headers();
      if (headers["content-security-policy"]) {
        const directives = headers["content-security-policy"].split(";");
        headers["content-security-policy"] = directives.filter((directive) => directive.trim().toLowerCase() !== "upgrade-insecure-requests").join(";");
        evidence.localHttpCspAdjusted ||= directives.length !== headers["content-security-policy"].split(";").length;
      }
      return route.fulfill({ response, headers });
    }
    if (url.pathname === "/api/auth/me") return route.fulfill({ status: 200, json: { user: null } });
    if (request.resourceType() === "image") {
      const imagePath = url.pathname === "/_next/image" ? url.searchParams.get("url") ?? "" : url.pathname;
      if (imageFailure && [FAIR_IMAGE, MCCURDY_IMAGE].includes(imagePath)) return route.abort();
      // Only bundled bytes decode in fixture mode. No Google/Mapbox photo proxy
      // or external source is requested simply to verify a layout.
      if (!["/images/", "/place-photos/", "/history-photos/", "/brand/", "/icons/"].some((prefix) => imagePath.startsWith(prefix))) return route.abort();
      return route.continue();
    }
    const summary = /^\/api\/events\/([^/]+)\/summary$/.exec(url.pathname);
    if (request.method() === "GET" && summary) {
      evidence.eventReads.push(decodeURIComponent(summary[1]));
      if (fixtures) return route.fulfill({ status: 200, json: { event: fixtures.find((event) => event.slug === decodeURIComponent(summary[1])) ?? null } });
      return route.continue();
    }
    if (request.method() === "GET" && url.pathname === "/api/events/browse") {
      if (fixtures) {
        const now = new Date();
        const liveSlugs = fixtures.filter((event) => isConfirmedLiveEvent(event, now)).map((event) => event.slug);
        return route.fulfill({ status: 200, json: { events: fixtures, liveSlugs, generatedAt: now.toISOString(), sourceHealth: { degraded: false, issues: [] } } });
      }
      return route.continue();
    }
    if (request.method() === "GET" && url.pathname === "/api/today/events") {
      evidence.todayReads += 1;
      evidence.todayScopes.push(url.searchParams.get("in"));
      if (fixtures) {
        const summary = (event: EventWithMeta, moment: "Now" | "Later") => ({
          ...eventCredit(event),
          slug: event.slug, title: event.title, venue: event.venue_name, municipality: event.municipality,
          time: new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).format(new Date(event.starts_at)),
          endTime: new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).format(new Date(event.ends_at)),
          price: event.price_text, moment, image: null, free: false, ticket_status: event.ticket_status,
          visual: eventCardVisual(event, { venuePhotos: "free-reviewed" }),
        });
        return route.fulfill({ status: 200, json: {
          partial: false, events: sameDay ? [{
            ...summary(fixtures[0], "Later"),
            showtimes: fixtures.map(row => ({
              slug: row.slug, starts_at: row.starts_at, time: summary(row, "Later").time,
              ticket_status: row.ticket_status, price: row.price_text,
            })),
          }] : [summary(fixtures[0], "Now")],
          tomorrow: !sameDay && fixtures[1] ? summary(fixtures[1], "Later") : undefined,
        } });
      }
      return route.continue();
    }
    const savedRead = request.method() === "POST" && url.pathname === "/api/events/by-slugs";
    if (savedRead) {
      evidence.savedReads += 1;
      if (fixtures) {
        const slugs = (request.postDataJSON() as { slugs?: string[] }).slugs ?? [];
        const events = fixtures.filter((event) => slugs.includes(event.slug));
        return route.fulfill({ status: 200, json: { events, resolvedSlugs: events.map((event) => event.slug), unresolvedSlugs: [], missingSlugs: slugs.filter((slug) => !events.some((event) => event.slug === slug)), degraded: false } });
      }
      return route.continue();
    }
    // A read-only unavailable response exercises the app's honest failure
    // state. WebKit can surface an aborted same-origin fetch as a page-level
    // access-control exception even when the application catches rejection.
    if (!LIVE && url.pathname.startsWith("/api/") && request.method() === "GET") {
      return route.fulfill({ status: 503, json: { error: "Declared unavailable read in mobile acceptance" } });
    }
    if (url.pathname.startsWith("/api/") || !["GET", "HEAD"].includes(request.method())) return route.abort();
    return route.continue();
  });
  return { evidence, origin, goto: (path: string) => page.goto(new URL(path, origin).href, { waitUntil: "domcontentloaded" }) };
}

async function assertPageWidth(page: Page) {
  const widths = await page.evaluate(() => ({ viewport: innerWidth, body: document.body.scrollWidth, document: document.documentElement.scrollWidth }));
  expect(widths.body, "body must not horizontally overflow").toBeLessThanOrEqual(widths.viewport + 1);
  expect(widths.document, "document must not horizontally overflow").toBeLessThanOrEqual(widths.viewport + 1);
  return widths;
}

async function nativeTarget(control: Locator) {
  await control.scrollIntoViewIfNeeded();
  let lastProbe: unknown;
  try {
  await expect.poll(async () => {
    const probe = await control.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    const hit = document.elementFromPoint(x, y);
    // .tap-44 may extend a 36px icon face. Check its real pseudo-element size,
    // then test physical ownership one pixel inside the 44px target. A half-
    // pixel sample at x=311.5 was rounded into the adjacent control at x=312
    // even though Agenda's measured target was exactly 44px (x=268..312).
    const after = getComputedStyle(node, "::after");
    const extendsTarget = after.content !== "none" && after.pointerEvents !== "none" && after.position === "absolute";
    const effectiveWidth = Math.max(rect.width, extendsTarget ? parseFloat(after.width) || 0 : 0);
    const effectiveHeight = Math.max(rect.height, extendsTarget ? parseFloat(after.height) || 0 : 0);
    const largeEnough = Math.round(effectiveWidth * 100) / 100 >= 44 && Math.round(effectiveHeight * 100) / 100 >= 44;
    const points = [[x, y], [x - 21, y], [x + 21, y], [x, y - 21], [x, y + 21]];
    const hits = points.map(([px, py]) => {
      const owner = document.elementFromPoint(px, py);
      return px >= 0 && py >= 0 && px < innerWidth && py < innerHeight && owner !== null && node.contains(owner);
    });
    return { name: node.getAttribute("aria-label"), bounds: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, effectiveWidth, effectiveHeight, viewport: { width: innerWidth, height: innerHeight }, hits,
      hitOwners: points.map(([px, py]) => { const owner = document.elementFromPoint(px, py); return owner ? { tag: owner.tagName, class: owner.getAttribute("class"), label: owner.getAttribute("aria-label") } : null; }), ready: largeEnough && Boolean(hit && node.contains(hit)) && hits.every(Boolean) };
    });
    lastProbe = probe;
    return probe.ready;
  }, { message: "The real 44px target must be unobscured by the sticky header, another card, or fixed tabs" }).toBe(true);
  } catch (error) {
    await writeFile(test.info().outputPath("unreachable-target-probe.json"), JSON.stringify(lastProbe, null, 2));
    await test.info().attach("unreachable-target-probe", { contentType: "application/json", body: JSON.stringify(lastProbe, null, 2) });
    await control.page().screenshot({ path: test.info().outputPath("unreachable-target.png"), fullPage: false });
    throw error;
  }
}

async function decodedOwnedPhoto(shortlist: Locator, src: string) {
  const images = shortlist.locator("img").filter({ visible: true });
  const indexOfSource = () => images.evaluateAll((nodes, expected) => nodes.findIndex((node) => {
    const photo = node as HTMLImageElement;
    const url = new URL(photo.currentSrc || photo.src, document.baseURI);
    return decodeURIComponent(url.searchParams.get("url") ?? url.pathname) === expected;
  }), src);
  await expect.poll(indexOfSource, { message: `The real discovery surface must contain the expected matched image: ${src}` }).toBeGreaterThanOrEqual(0);
  const image = images.nth(await indexOfSource());
  await expect(image).toBeVisible();
  // The photograph intentionally pans slowly. Scroll its stable card rather
  // than waiting for the decorative image transform to stop animating.
  await image.locator("xpath=ancestor::article[1]").scrollIntoViewIfNeeded();
  await expect.poll(() => image.evaluate(async (node) => {
    const photo = node as HTMLImageElement;
    await photo.decode().catch(() => undefined);
    return photo.isConnected && photo.complete && photo.naturalWidth > 1 && photo.naturalHeight > 1;
  })).toBe(true);
  const actual = await image.evaluate((node) => {
    const photo = node as HTMLImageElement;
    const url = new URL(photo.currentSrc || photo.src, document.baseURI);
    return decodeURIComponent(url.searchParams.get("url") ?? url.pathname);
  });
  expect(actual).toBe(src);
  return image;
}

async function aa(shortlist: Locator, page: Page) {
  await page.addScriptTag({ path: resolve("node_modules/axe-core/axe.min.js") });
  const violations = await shortlist.evaluate(async (node) => {
    const axe = (window as unknown as { axe: { run: (context: Element, options: object) => Promise<{ violations: unknown[] }> } }).axe;
    return (await axe.run(node, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }, resultTypes: ["violations"] })).violations;
  });
  expect(violations).toEqual([]);
}

async function screen(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: false });
  await info.attach(name, { path, contentType: "image/png" });
}

async function eventDisplay(page: Page, name: "Agenda" | "List") {
  const control = page.getByRole("button", { name: `${name} view`, exact: true }).filter({ visible: true });
  if (await control.count() === 0) await page.locator('summary[aria-label^="Change event display."]').tap();
  const visible = page.getByRole("button", { name: `${name} view`, exact: true }).filter({ visible: true });
  await nativeTarget(visible);
  await visible.tap();
  await expect(page.getByRole("dialog", { name: "Event filters", exact: true })).toHaveCount(0);
}

if (!LIVE) {
  test("declared fixture: sold out belongs to one showtime on Today and Events", async ({ page, context, baseURL }, info) => {
    test.setTimeout(100_000);
    await page.setViewportSize({ width: 382, height: 580 });
    const [first] = offlineEvents();
    const tomorrow = new Date(buildHorizonBounds(new Date()).next24);
    const at = (hour: number, minute = 0) => easternWallToUtcISO(
      tomorrow.getUTCFullYear(), tomorrow.getUTCMonth() + 1, tomorrow.getUTCDate(), hour, minute,
    );
    // Today uses just the two local clock labels. Events needs a future pair
    // regardless of the CI runner's clock. The box office URL is shared.
    const show = { ...first, title: "Concert fixture", ticket_url: "https://example.test/shows/concert", price_text: "$12" };
    const pair: EventWithMeta[] = [
      { ...show, slug: "fixture-matinee", starts_at: at(14), ends_at: at(16), ticket_status: "sold_out" },
      { ...show, slug: "fixture-evening", starts_at: at(19, 30), ends_at: at(21, 30), ticket_status: "check_tickets" },
    ];
    const { goto, evidence } = await prepare(context, page, baseURL, pair, false, true);
    await goto(TODAY_PATH);
    const today = page.locator("[data-today-event-shortlist]");
    async function checkGroup(scope: Locator, name: string) {
      const card = scope.locator("[data-showtime-card]");
      await expect(card).toHaveCount(1, { timeout: 30_000 });
      await expect(scope.getByRole("heading", { name: show.title, exact: true })).toHaveCount(1);
      const choices = card.locator("[data-showtime]");
      await expect(choices).toHaveCount(2);
      await expect(choices.first().getByRole("link")).toHaveAccessibleName(/2:00 PM.*Sold out/);
      await expect(choices.last().getByRole("link")).toHaveAccessibleName(/7:30 PM/);
      await expect(choices.last().locator("[data-sold-out]")).toHaveCount(0);
      await expect(choices.first().locator("[data-sold-out]")).toBeVisible();
      for (const [i, choice] of (await choices.all()).entries()) {
        await expect(choice.getByRole("link")).toHaveAttribute("href", "/events/" + pair[i].slug);
        await expect(choice.locator("[data-save-ref]")).toHaveAttribute("data-save-ref", "event:" + pair[i].slug);
      }
      await card.evaluate(row => row.scrollIntoView({ block: "center", behavior: "instant" }));
      await screen(page, info, name);
      await aa(card, page);
      return choices;
    }
    const picks = await checkGroup(today, "today-tickets");
    const bookmark = picks.last().locator("[data-save-ref]");
    await bookmark.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
    await nativeTarget(bookmark);
    await bookmark.tap();
    await expect(bookmark).toHaveAttribute("aria-pressed", "true");
    await expect(picks.first().locator("[data-save-ref]")).toHaveAttribute("aria-pressed", "false");
    await goto("/events?in=frederick");
    await expect(page.locator('[data-events-complete="true"][data-events-interaction-ready="true"]')).toBeVisible({ timeout: 40_000 });
    const schedule = page.locator("[data-events-schedule]");
    const rows = await checkGroup(schedule, "events-tickets");
    await expect(rows.last().locator("[data-save-ref]")).toHaveAttribute("aria-pressed", "true");
    await expect(rows.first().locator("[data-save-ref]")).toHaveAttribute("aria-pressed", "false");
    for (const [index, row] of (await rows.all()).entries()) {
      const open = row.getByRole("link");
      await open.evaluate(link => link.scrollIntoView({ block: "center", behavior: "instant" }));
      await nativeTarget(open);
      await open.tap();
      const dialog = page.getByRole("dialog", { name: show.title, exact: true });
      await expect(dialog).toBeVisible();
      await expect(dialog.locator("[data-sold-out]")).toHaveCount(index === 0 ? 1 : 0);
      await expect(dialog.getByRole("link", { name: index === 0 ? "Ticket details" : "Tickets", exact: true })).toHaveAttribute("href", show.ticket_url);
      await expect.poll(() => page.evaluate(() => window.history.state?.__frederickRadiusLayer)).toMatch(/^event-sheet:/);
      await page.goBack();
      await expect(dialog).toHaveCount(0);
      await expect(open).toBeFocused();
    }
    for (const [width, height] of [[951, 585], [320, 568]]) {
      await page.setViewportSize({ width, height });
      if (width === 320) await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
      await expect(rows).toHaveCount(2);
      await rows.first().evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
      await screen(page, info, "events-" + width);
      for (const row of await rows.all()) {
        const [link, save] = await Promise.all([row.getByRole("link").boundingBox(), row.locator("[data-save-ref]").boundingBox()]);
        expect(link!.width).toBeGreaterThanOrEqual(44);
        expect(link!.height).toBeGreaterThanOrEqual(44);
        expect(link!.x + link!.width).toBeLessThanOrEqual(save!.x + 1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    expect(evidence.errors).toEqual([]);
  });

  test("declared fixture: travel stays usable on a short cover screen and after unfolding", async ({ page, context, baseURL }, info) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 382, height: 580 });
    const [first, other] = offlineEvents();
    const point = { lat: 39.4141261, lng: -77.4116974 };
    const garage = { lat: 39.4135367, lng: -77.4120474 };
    const show: EventWithMeta = {
      ...first, slug: "offline-travel", title: "Declared travel fixture",
      venue_name: "Weinberg Center for the Arts", venue_place_slug: "weinberg-center-for-the-arts-frederick",
      address: "20 W Patrick St", geom: point,
      sheet_travel: {
        point, note: null, endLabel: null, rail: null,
        garage: { name: "Court Street Garage", slug: "court-street-parking-garage-frederick",
          address: "2 S Court St, Frederick, MD", distance: "237 ft", geom: garage, rates: "$1/hr" },
        bus: { id: "162876", name: "Square Corner", location: "East Patrick Street at North Market Street",
          routes: ["40", "61", "BJS"], distance: "249 ft", outbound: null, returning: null },
      },
    };
    const { goto } = await prepare(context, page, baseURL, [show, other]);
    await goto("/events?in=frederick");
    await expect(page.locator('[data-events-interaction-ready="true"]')).toBeVisible({ timeout: 40_000 });
    const opener = page.locator("[data-events-schedule]").getByRole("link", { name: show.title, exact: true });
    await opener.tap();
    const panel = page.getByRole("dialog").getByRole("region", { name: "Getting there" });
    const route = async (name: RegExp) => new URL(await panel.getByRole("link", { name }).evaluate(a => (a as HTMLAnchorElement).href)).searchParams;
    const bus = panel.locator("summary", { hasText: "By bus" });
    await expect(panel.getByRole("link", { name: /Square Corner/ })).toHaveCount(0);
    await expect(panel.getByText("Court Street Garage", { exact: true })).toBeVisible();
    await nativeTarget(panel.getByRole("link", { name: "Walk to venue" }));
    await nativeTarget(panel.getByRole("link", { name: "Drive to garage" }));
    const direct = await route(/^Walk to venue$/);
    const drive = await route(/^Drive to garage$/);
    const walk = await route(/Walk from garage/);
    expect(direct.get("travelmode")).toBe("walking");
    expect(direct.get("destination")).toBe(`${point.lat},${point.lng}`);
    expect(direct.has("origin")).toBe(false);
    expect(drive.get("travelmode")).toBe("driving");
    expect(drive.get("destination")).toBe(`${garage.lat},${garage.lng}`);
    expect(drive.has("origin")).toBe(false);
    expect(walk.get("travelmode")).toBe("walking");
    expect(walk.get("origin")).toBe(drive.get("destination"));
    expect(walk.get("destination")).toBe(direct.get("destination"));
    const home = panel.locator("summary", { hasText: "Getting home" });
    await home.tap();
    await expect(panel.getByText("$1/hr")).toBeVisible();
    const back = await route(/Walk back to Court/);
    expect(back.get("destination")).toBe(walk.get("origin"));
    expect(back.get("origin")).toBe(walk.get("destination"));
    expect(back.get("travelmode")).toBe("walking");
    await nativeTarget(bus);
    await bus.tap();
    await expect(panel.getByRole("link", { name: /Square Corner/ })).toHaveAttribute("href", "/transit?stop=162876#my-stop-heading");
    await expect(panel.getByText("Routes 40, 61, BJS")).toBeVisible();
    const ride = panel.getByRole("link", { name: "Plan bus ride home" });
    const trip = await route(/Plan bus ride home/);
    expect(trip.get("origin")).toBe("39.4141261,-77.4116974");
    expect(trip.get("travelmode")).toBe("transit");
    expect(trip.has("destination")).toBe(false);
    await expect(panel.getByText(/Event ends/)).toHaveCount(0);
    await nativeTarget(ride);
    await screen(page, info, "return-trip-cover");
    await aa(panel, page);
    for (const [width, height] of [[594, 368], [951, 585], [320, 568]]) {
      await page.setViewportSize({ width, height });
      if (width === 320) await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
      await expect(bus.locator("..")).toHaveJSProperty("open", true);
      await expect(ride).toBeVisible();
      await expect.poll(() => panel.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
      await assertPageWidth(page);
    }
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  for (const width of [320, 390, 768, 1280]) {
    test("dated Events list keeps time, Save and Back connected at " + width + "px", async ({ page, context, baseURL }, info) => {
      test.setTimeout(60_000);
      await page.setViewportSize({ width, height: width === 768 ? 1024 : 844 });
      const [fair, field, third] = offlineEvents();
      const { next24 } = buildHorizonBounds(new Date());
      const dated = (row: EventWithMeta, title: string, offset: number, duration: number) => ({
        ...row, title,
        starts_at: new Date(next24 + offset * 3_600_000).toISOString(),
        ends_at: new Date(next24 + (offset + duration) * 3_600_000).toISOString(),
      });
      const tonight = dated(fair, "Winter night market", -6, 6);
      const tomorrow = dated(field, "Community fun run", 10, 2);
      const matinee = dated(third, "Holiday concert", 14, 1.5);
      const { evidence, goto } = await prepare(context, page, baseURL, [matinee, tomorrow, tonight]);
      await goto("/events?in=frederick");
      await expect(page.locator('[data-events-complete="true"][data-events-interaction-ready="true"]')).toBeVisible({ timeout: 40_000 });
      if (width === 320) {
        await page.evaluate(() => document.fonts.ready);
        await page.locator("[data-events-panorama] img").evaluate(node => (node as HTMLImageElement).decode());
        await screen(page, info, "events-dated-320-standard");
        await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
        const tabs = page.locator('[data-bottom-nav-shell] nav[aria-label="Primary"] a');
        await expect(tabs).toHaveCount(4);
        const edges = await tabs.evaluateAll(links => links.map(link => {
          const label = link.querySelector("[data-press-face] > span")!;
          const range = document.createRange();
          range.selectNodeContents(label);
          const box = range.getBoundingClientRect();
          return { left: box.left, right: box.right };
        }));
        for (let i = 1; i < edges.length; i++) expect(edges[i].left - edges[i - 1].right).toBeGreaterThanOrEqual(3);
      }
      const schedule = page.locator("[data-events-schedule]");
      const rows = schedule.locator('article[data-event-card-layout="schedule"]');
      await expect(rows).toHaveCount(3);
      await expect(schedule.locator("h2")).toHaveText([/^Tonight · /, /^Tomorrow · /]);
      await expect(rows.locator("h3")).toHaveText([tonight.title, tomorrow.title, matinee.title]);
      await expect(rows.first().locator("[data-event-row-when]")).toContainText(/6:00\s*PM/);
      await expect(page.locator("[data-event-filter-scope]")).toBeVisible();
      await expect(page.locator("[data-event-filter-scope]")).toHaveText("Frederick City");
      await expect(rows.first().locator("[data-event-card-venue]")).toHaveText(tonight.venue_name + " · " + tonight.price_text);
      const end = rows.nth(1).locator("[data-event-row-when] [data-event-card-time]");
      await expect(end).toBeVisible();
      await expect(end).toHaveText(/^Until /);
      await expect(rows.locator("img, [data-event-what-happens], [data-event-row-glyph]")).toHaveCount(0);
      // At enlarged sizes the title gets its own line above the clock.
      // Keep Save separate both vertically and beside the clock.
      const rem = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
      for (const row of await rows.all()) {
        const [frame, facts, save, clock] = await Promise.all([
          row.boundingBox(), row.locator("[data-event-card-heading]").boundingBox(),
          row.locator("[data-save-ref]").boundingBox(), row.locator("[data-event-row-when]").boundingBox(),
        ]);
        expect(facts!.width).toBeGreaterThan(0);
        expect(save!.width).toBeGreaterThanOrEqual(44);
        expect(save!.height).toBeGreaterThanOrEqual(44);
        expect(clock!.x + clock!.width).toBeLessThanOrEqual(save!.x + 1);
        if (frame!.width <= 22 * rem) {
          expect(facts!.width).toBeCloseTo(frame!.width, 0);
          expect(facts!.y + facts!.height).toBeLessThanOrEqual(Math.min(clock!.y, save!.y) + 1);
        } else {
          expect(facts!.x + facts!.width).toBeLessThanOrEqual(save!.x + 1);
        }
      }
      const scene = page.locator("[data-events-panorama] img");
      await expect(scene).toHaveAttribute("alt", "");
      await expect.poll(() => scene.evaluate(async node => {
        const image = node as HTMLImageElement;
        await image.decode().catch(() => undefined);
        return image.complete && image.naturalWidth > 1 && image.naturalHeight > 1;
      })).toBe(true);
      await assertPageWidth(page);
      if (width === 390) await aa(schedule, page);
      await screen(page, info, "events-dated-" + width);
      const first = rows.first();
      const save = first.locator("[data-save-ref]");
      await expect(save).toBeEnabled();
      await nativeTarget(save);
      await save.tap();
      await expect(save).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      if (width === 390) {
        // Keep the same occurrence saved through closed, rotated, open
        // and split windows. Use the real layout and navigation reserve.
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
        for (const [w, h] of [[382, 580], [594, 368], [951, 585], [385, 571], [390, 844]]) {
          await page.setViewportSize({ width: w, height: h });
          await expect(save).toHaveAttribute("aria-pressed", "true");
          await expect.poll(() => first.locator("h3").evaluate((label) => {
            const nav = document.querySelector('[data-bottom-nav-shell] nav[aria-label="Primary"]')?.getBoundingClientRect();
            const header = document.querySelector(".eb-head")!.getBoundingClientRect();
            const title = label.getBoundingClientRect();
            return title.top >= header.bottom - 1 && title.bottom <= (nav?.height ? nav.top : innerHeight) + 1;
          }), { message: `First performance clears both toolbars at ${w} × ${h}` }).toBe(true);
          await assertPageWidth(page);
        }
      }
      const open = first.getByRole("link", { name: tonight.title, exact: true });
      const before = page.url();
      if (width === 320) {
        // An enlarged schedule needs room for the first title after Save.
        // A 44px tap must reach the event even when its top edge is near Reset.
        await expect(page.locator(".eb-dock")).toHaveCSS("position", "relative");
        const board = page.locator("[data-dated-board]");
        expect(await board.evaluate(node => node.clientWidth / parseFloat(getComputedStyle(document.documentElement).fontSize))).toBeLessThan(14);
      }
      await nativeTarget(open);
      await open.tap();
      const dialog = page.getByRole("dialog", { name: tonight.title, exact: true });
      await expect(dialog).toBeVisible();
      await expect.poll(() => page.evaluate(() => window.history.state?.__frederickRadiusLayer)).toMatch(/^event-sheet:/);
      await expect(dialog.getByRole("link", { name: "Event details in Radius", exact: true })).toBeVisible();
      await page.goBack();
      await expect(dialog).toHaveCount(0);
      await expect(page).toHaveURL(before);
      await expect(open).toBeFocused();
      await expect(save).toHaveAttribute("aria-pressed", "true");
      await eventDisplay(page, "Agenda");
      await expect(schedule).toHaveCount(0);
      await eventDisplay(page, "List");
      await expect(rows).toHaveCount(3);
      expect(new URL(page.url()).searchParams.get("in")).toBe("frederick");
      expect(new URL(page.url()).searchParams.get("sort")).toBeNull();
      expect(evidence.errors).toEqual([]);
    });
  }

  for (const width of [390, 1024]) {
    test(`photo-first Events opens a dated pick and restores both windows at ${width}px`, async ({ page, context, baseURL }, info) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height: 844 });
      const [fair, field] = offlineEvents();
      const { next24, weekendEnd } = buildHorizonBounds(new Date());
      const hour = 3_600_000;
      const dated = (row: EventWithMeta, start: number, end: number) => ({
        ...row, starts_at: new Date(start).toISOString(), ends_at: new Date(end).toISOString(),
      });
      const tonight = dated(fair, next24 - 6 * hour, next24);
      const weekend = [
        dated(field, weekendEnd - 4 * hour, weekendEnd),
        dated({ ...fair, slug: "offline-discovery-delaplaine", title: "Offline printmaking fixture",
          venue_name: "Delaplaine Arts Center", venue_place_slug: "delaplaine-arts-center-frederick" },
        weekendEnd - 3 * hour, weekendEnd),
      ];
      const expired = dated({ ...fair, slug: "offline-discovery-ended", title: "Concluded fixture" }, next24 - 36 * hour, next24 - 34 * hour);
      const { evidence, goto } = await prepare(context, page, baseURL, [tonight, ...weekend, expired]);
      await goto("/events?in=frederick&sort=recommended");
      await expect(page.locator('[data-events-complete="true"][data-events-interaction-ready="true"]')).toBeVisible({ timeout: 45_000 });
      const overview = page.locator("[data-events-overview]");
      const evening = overview.getByRole("region", { name: "Tonight", exact: true });
      const upcoming = overview.getByRole("region", { name: "This weekend", exact: true });
      const pick = evening.getByRole("link", { name: tonight.title, exact: true });
      await expect(pick).toBeVisible();
      for (const row of weekend) await expect(upcoming.getByRole("link", { name: row.title, exact: true })).toBeVisible();
      await expect(overview.getByText(expired.title)).toHaveCount(0);
      await expect(overview.locator("article")).toHaveCount(3);
      await expect(evening).toContainText(tonight.venue_name!);
      await expect(evening).toContainText(/6:00\s*pm/i);
      await assertPageWidth(page);
      await expect(evening.locator("[data-event-poster-photo]")).toBeInViewport();
      await expect(upcoming.getByRole("heading", { name: "This weekend" })).toBeInViewport();
      await decodedOwnedPhoto(evening, FAIR_IMAGE);
      await decodedOwnedPhoto(upcoming, MCCURDY_IMAGE);
      const licensed = upcoming.locator('[data-decision-id="offline-discovery-delaplaine"]');
      await decodedOwnedPhoto(licensed, "/place-photos/delaplaine-exterior.jpg");
      await expect(licensed.locator("[data-event-photo-credit]")).toContainText("Acroterion");
      await expect(licensed.locator('a[data-decision-action="open"] [data-event-photo-credit]')).toHaveCount(0);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      const title = page.getByRole("heading", { name: "What’s on", exact: true });
      await expect.poll(() => title.evaluate((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return [...range.getClientRects()].filter(rect => rect.width && rect.height).every(rect =>
          [0.1, 0.5, 0.9].every(fraction => node.contains(document.elementFromPoint(
            rect.left + fraction * rect.width, rect.top + rect.height / 2,
          ))));
      }), { message: "The complete Events title must be readable beside the browse controls" }).toBe(true);
      await screen(page, info, "events-tonight-weekend");
      if (width === 390) {
        const tabs = page.getByRole("navigation", { name: "Primary", exact: true }).filter({ visible: true });
        const tabTop = await tabs.evaluate(node => node.getBoundingClientRect().top);
        const when = evening.locator("[data-event-row-when]");
        await expect(when).toContainText(/6:00\s*PM/i);
        const day = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "America/New_York" }).format(new Date(tonight.starts_at));
        await expect(when).toContainText(day);
        for (const fact of [pick, when]) {
          const box = (await fact.boundingBox())!;
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.y + box.height).toBeLessThanOrEqual(tabTop);
        }
        const rows = await upcoming.locator("article").evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
        expect(rows).toHaveLength(weekend.length);
        expect(rows[0].width).toBeCloseTo((await upcoming.boundingBox())!.width, 0);
        expect(rows[1].width).toBeCloseTo(rows[0].width, 0);
        expect(rows[1].left).toBeCloseTo(rows[0].left, 0);
        expect(rows[1].top).toBeGreaterThanOrEqual(rows[0].bottom);

      }

      await nativeTarget(pick);
      const browseUrl = page.url();
      await expect(pick).toHaveAttribute("href", "/events/" + tonight.slug);
      await expect(pick).toHaveAccessibleDescription(/Frederick time.*6:00 PM to .*12:00 AM/i);
      if (width === 390) {
        const rail = evening.locator("[data-event-time-rail]");
        await rail.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
        const box = (await rail.boundingBox())!;
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      } else {
        await pick.focus();
        await pick.press("Enter");
      }
      const dialog = page.getByRole("dialog", { name: tonight.title, exact: true });
      await expect(dialog).toBeVisible();
      expect(evidence.eventReads).toContain(tonight.slug);
      await expect.poll(() => page.evaluate(() => window.history.state?.__frederickRadiusLayer)).toMatch(/^event-sheet:/);
      await expect(dialog.getByRole("link", { name: "Event details in Radius", exact: true })).toBeVisible();
      await page.goBack();
      await expect(dialog).toHaveCount(0);
      await expect(page).toHaveURL(browseUrl);
      await expect(pick).toBeFocused();
      await expect(upcoming.getByRole("link", { name: weekend[1].title })).toBeVisible();
      if (width === 390) {
        const tabs = page.getByRole("navigation", { name: "Primary", exact: true }).filter({ visible: true });
        const tabTop = await tabs.evaluate(node => node.getBoundingClientRect().top);
        // Native Back can finish restoring the previous scroll position after
        // focus returns. Verify the actual row is fully reachable after that.
        await expect(async () => {
          await licensed.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
          const rowBox = (await licensed.boundingBox())!;
          expect(rowBox.y).toBeGreaterThanOrEqual(0);
          expect(rowBox.y + rowBox.height).toBeLessThanOrEqual(tabTop);
        }).toPass({ timeout: 5000 });
        const rights = licensed.locator("details[data-overview-photo-rights]");
        await rights.locator("summary").tap();
        await expect(rights.getByRole("link", { name: /CC BY-SA/ })).toBeVisible();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await rights.locator("summary").tap();
        const second = licensed.getByRole("link", { name: weekend[1].title, exact: true });
        await nativeTarget(second);
        await second.tap();
        await expect(page.getByRole("dialog", { name: weekend[1].title, exact: true })).toBeVisible();
        await page.goBack();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(second).toBeFocused();
      }
      const openTonight = width === 390;
      const section = openTonight ? evening : upcoming;
      await section.getByRole("button", { name: openTonight ? "See all events tonight" : "See all events this weekend" }).tap();
      await expect(overview).toHaveCount(0);
      await expect.poll(() => {
        const filtered = new URL(page.url()).searchParams;
        return [filtered.get("in"), filtered.get("tod"), filtered.get("when") ?? filtered.get("lens")];
      }).toEqual(["frederick", openTonight ? "evening" : null, openTonight ? "today" : "weekend"]);
      const selected = openTonight ? tonight : weekend[0];
      await expect(page.locator('a[href="/events/' + selected.slug + '"]')).toBeVisible();
      expect(evidence.errors).toEqual([]);
    });
  }

  for (const width of [390, 320]) {
    test(`declared fixture: Today photo choices save and return without losing scope at ${width}px${width === 320 ? " and 200% text" : ""}`, async ({ page, context, baseURL }, info) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height: 844 });
      const events = todayAndTomorrowFixtures();
      const { evidence, goto } = await prepare(context, page, baseURL, events);
      await goto(TODAY_PATH);
      const shortlist = page.locator("[data-today-event-shortlist]");
      await expect(shortlist).toContainText(events[0].title);
      expect(evidence.todayReads, "The synthetic event comes through the actual scoped recovery API, not replacement HTML").toBeGreaterThan(0);
      expect(evidence.todayScopes).toContain("frederick");
      const current = shortlist.locator("ul [data-today-event-row]");
      await expect(current).toHaveCount(1);
      await decodedOwnedPhoto(current, FAIR_IMAGE);
      const tomorrow = shortlist.getByRole("region", { name: "Tomorrow", exact: true });
      await expect(tomorrow.getByRole("link", { name: events[1].title, exact: true })).toHaveAttribute("href", "/events/" + events[1].slug);
      await expect(tomorrow.locator("img")).toHaveCount(0);
      const weekend = shortlist.getByRole("link", { name: /^All weekend events/ });
      const destination = new URL((await weekend.getAttribute("href"))!, page.url());
      expect(destination.pathname).toBe("/events");
      expect(destination.searchParams.get("when")).toBe("weekend");
      expect(destination.searchParams.get("in")).toBe("frederick");
      const trigger = shortlist.locator(`a[href="/events/${events[0].slug}"]`).first();
      const normalText = await trigger.evaluate((node) => parseFloat(getComputedStyle(node.querySelector("h3") ?? node).fontSize));
      if (width === 320) {
        await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
        expect(await trigger.evaluate((node) => parseFloat(getComputedStyle(node.querySelector("h3") ?? node).fontSize)) / normalText).toBeCloseTo(2, 2);
      }
      await assertPageWidth(page);
      await nativeTarget(trigger);
      const origin = new URL(page.url());
      const before = await page.evaluate(() => scrollY);
      await screen(page, info, "today-visual-shortlist");
      await trigger.tap();
      const dialog = page.getByRole("dialog", { name: events[0].title, exact: true });
      await expect(dialog).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(1);
      await page.goBack();
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
      expect(new URL(page.url()).search).toBe(origin.search);
      await expect.poll(() => page.evaluate((position) => Math.abs(scrollY - position), before)).toBeLessThan(80);
      await trigger.tap();
      const save = dialog.locator(`[data-save-ref="event:${events[0].slug}"]`);
      await expect(save).toBeEnabled();
      await nativeTarget(save);
      await save.tap();
      await expect(save).toHaveAttribute("aria-pressed", "true");
      const committed = await page.evaluate((key) => localStorage.getItem(key), SAVED_KEY);
      expect(JSON.parse(committed!)).toEqual([{ type: "event", id: events[0].slug, saved_at: expect.any(String) }]);
      const full = dialog.getByRole("link", { name: "Event details in Radius", exact: true });
      const fullHref = new URL((await full.getAttribute("href"))!, page.url());
      expect(fullHref.pathname).toBe(`/events/${events[0].slug}`);
      expect(fullHref.searchParams.get("returnTo")).toBe(`${origin.pathname}${origin.search}`);
      // Fictional DTOs cannot resolve the real server's detail loader. Preserve
      // this honest boundary: live mode below must navigate the actual page.
      await page.goBack();
      await expect(dialog).toHaveCount(0);
      await page.getByRole("navigation", { name: "Primary", exact: true }).filter({ visible: true }).getByRole("link", { name: "Saved", exact: true }).tap();
      await expect(page).toHaveURL(/\/my-radius/);
      const saved = page.locator(`[id="swe-slot-${events[0].slug}"]`);
      await expect(saved).toContainText(events[0].title);
      // Useful now and Upcoming previously rendered the same performance twice.
      await expect(page.locator(`main a[href^="/events/${events[0].slug}"]`)).toHaveCount(1);
      // The actual title link must remain a physical target, including the
      // 320px enlarged-text document retained from the discovery journey.
      await nativeTarget(saved.locator('a[href^="/events/"]').first());
      expect(evidence.savedReads).toBeGreaterThan(0);
      // Reaching the real Saved link can start a document prefetch. Keep
      // WebKit's strict error observer from seeing that read canceled by our
      // intentional reload; Chromium still uses actual UI readiness above.
      if (context.browser()?.browserType().name() === "webkit") {
        await page.waitForLoadState("networkidle", { timeout: 10_000 });
      }
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(saved).toContainText(events[0].title);
      await nativeTarget(saved.locator('a[href^="/events/"]').first());
      expect(await page.evaluate((key) => localStorage.getItem(key), SAVED_KEY)).toBe(committed);
      const savedHref = new URL((await saved.locator('a[href^="/events/"]').first().getAttribute("href"))!, page.url());
      expect(savedHref.pathname).toBe(`/events/${events[0].slug}`);
      expect(savedHref.searchParams.get("returnTo")).toBe("/my-radius");
      await assertPageWidth(page);
      await screen(page, info, "saved-exact-event");
      expect(evidence.errors).toEqual([]);
      await info.attach("declared-fixture-proof-boundary", { contentType: "application/json", body: JSON.stringify({ fixture: true, fullPageSSRExercised: false, browserProviderCallsAllowed: false, serverProviderBehavior: "Not established by the browser network guard", width, enlarged: width === 320, savedSlug: events[0].slug, returnTo: fullHref.searchParams.get("returnTo"), ...evidence }) });
    });
  }

  test("declared fixture: Recommended retains the same town and time through Agenda and back", async ({ page, context, baseURL }, info) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const events = offlineEvents();
    const { evidence, goto, origin } = await prepare(context, page, baseURL, events);
    expect(["localhost", "127.0.0.1", "[::1]"]).toContain(origin.hostname);
    const detailPrefetches: string[] = [];
    const otherTabPrefetches: string[] = [];
    const fixturePaths = new Set(events.map(event => `/events/${event.slug}`));
    page.on("request", request => {
      const url = new URL(request.url());
      if (url.origin === origin.origin && ["/today", "/my-radius"].includes(url.pathname)
        && request.headers()["next-router-prefetch"] === "1") otherTabPrefetches.push(url.pathname);
      if (url.origin === origin.origin && fixturePaths.has(url.pathname)
        && request.headers()["next-router-prefetch"] === "1") detailPrefetches.push(url.pathname);
    });
    await goto(EVENTS_PATH);
    await expect(page.locator("[data-events-interaction-ready]")).toHaveAttribute("data-events-interaction-ready", "true");
    const shortlist = page.locator("[data-events-visual-shortlist]");
    const discovery = page.locator("[data-events-personalized-view]");
    await expect(shortlist).toContainText(events[0].title);
    await expect(discovery).toContainText(events[1].title);
    await expect(shortlist).not.toContainText(events[2].title);
    await decodedOwnedPhoto(discovery, FAIR_IMAGE);
    await decodedOwnedPhoto(discovery, MCCURDY_IMAGE);
    const recommended = await discovery.locator('a[href^="/events/"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
    expect(new Set(recommended).size).toBe(recommended.length);
    const paramsBefore = new URL(page.url()).searchParams;
    expect(paramsBefore.get("in")).toBe("frederick");
    expect(paramsBefore.get("lens")).toBe("today");
    await aa(shortlist, page);
    await screen(page, info, "events-visual-recommendations");
    await eventDisplay(page, "Agenda");
    await expect(shortlist).toHaveCount(0);
    await expect(page.locator(`main a[href="/events/${events[0].slug}"]`).first()).toBeVisible();
    expect(new URL(page.url()).searchParams.get("in")).toBe("frederick");
    expect(new URL(page.url()).searchParams.get("lens")).toBe("today");
    await eventDisplay(page, "List");
    await expect(shortlist).toContainText(events[0].title);
    expect(await discovery.locator('a[href^="/events/"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")))).toEqual(recommended);
    expect(new URL(page.url()).searchParams.get("in")).toBe("frederick");
    expect(new URL(page.url()).searchParams.get("lens")).toBe("today");
    const beforeCalendar = new URL(page.url()).pathname + new URL(page.url()).search;
    await expect(page.locator("[data-pulse-indicator]")).toHaveAttribute("data-pulse-state", "unavailable");
    // This narrow direct-document check must not cancel unrelated Next
    // prefetches in WebKit. UI readiness above still uses real DOM assertions.
    await page.waitForLoadState("networkidle", { timeout: 10_000 });
    // This is direct navigation to the monthly route, not proof of a visible
    // calendar entry point. Its real page and browser Back must retain the
    // prior Recommendations state without a fabricated calendar document.
    await goto("/events/calendar");
    await expect(page.getByRole("heading", { name: "Events calendar", exact: true })).toBeVisible();
    // The unavailable status is a real 503 fixture state. Wait for this
    // document's hydration before leaving, rather than aborting an unrelated
    // intercepted status fetch in WebKit during the direct Back check.
    await expect(page.locator("[data-pulse-indicator]")).toHaveAttribute("data-pulse-state", "unavailable");
    await page.waitForLoadState("networkidle", { timeout: 10_000 });
    await page.goBack();
    await expect(page.locator("[data-events-interaction-ready]")).toHaveAttribute("data-events-interaction-ready", "true");
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(beforeCalendar);
    await expect(shortlist).toContainText(events[0].title);
    expect(await discovery.locator('a[href^="/events/"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")))).toEqual(recommended);
    await assertPageWidth(page);
    expect(evidence.errors).toEqual([]);
    expect(otherTabPrefetches, "Visiting Events alone must not stream Today or Saved").toEqual([]);
    expect(detailPrefetches, "The Agenda must not load every visible event detail without a choice").toEqual([]);
    await info.attach("recommendations-roundtrip", { contentType: "application/json", body: JSON.stringify({ fixture: true, recommended, otherTabPrefetches, detailPrefetches, query: new URL(page.url()).search, ...evidence }) });
  });

  test("declared fixture: failed venue images keep useful facts, event details and Save at 320px with 200% text", async ({ page, context, baseURL }, info) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 320, height: 844 });
    const events = todayAndTomorrowFixtures();
    const { evidence, goto } = await prepare(context, page, baseURL, events, true);
    await goto(TODAY_PATH);
    const shortlist = page.locator("[data-today-event-shortlist]");
    await expect(shortlist).toContainText(events[0].title);
    await expect(shortlist.locator("img")).toHaveCount(0);
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await expect(shortlist).toContainText("Frederick Fairgrounds");
    const trigger = shortlist.locator(`a[href="/events/${events[0].slug}"]`).first();
    await nativeTarget(trigger);
    await assertPageWidth(page);
    await trigger.tap();
    const dialog = page.getByRole("dialog", { name: events[0].title, exact: true });
    await expect(dialog).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(1);
    const save = dialog.locator(`[data-save-ref="event:${events[0].slug}"]`);
    await expect(save).toBeEnabled();
    await nativeTarget(save);
    await save.tap();
    await expect(save).toHaveAttribute("aria-pressed", "true");
    await assertPageWidth(page);
    await screen(page, info, "image-failure-enlarged-event");
    expect(evidence.errors).toEqual([]);
  });
} else {
  test("live release: a currently published illustrated Today event completes detail, Save, Saved, directions and Back on a phone", async ({ page, context, baseURL }, info) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const { evidence, goto, origin } = await prepare(context, page, baseURL);
    const response = await goto(TODAY_PATH);
    expect(response?.status()).toBe(200);
    const shortlist = page.locator("[data-today-event-shortlist]");
    await expect(shortlist.locator("img").filter({ visible: true }).first()).toBeVisible();
    const image = shortlist.locator("img").filter({ visible: true }).first();
    await image.locator("xpath=ancestor::article[1]").scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate(async (node) => { const photo = node as HTMLImageElement; await photo.decode().catch(() => undefined); return photo.complete && photo.naturalWidth > 1; })).toBe(true);
    const trigger = image.locator('xpath=ancestor::a[starts-with(@href,"/events/")][1]');
    const href = (await trigger.getAttribute("href"))!;
    const slug = new URL(href, origin).pathname.replace("/events/", "");
    const displayedTitle = (await trigger.getByRole("heading").first().innerText()).trim();
    const record = await page.evaluate(async (id) => {
      const result = await fetch(`/api/events/${encodeURIComponent(id)}/summary?v=travel-1`);
      return result.ok ? (await result.json()).event as EventWithMeta | null : null;
    }, slug);
    expect(record?.slug).toBe(slug);
    expect(Date.parse(record!.ends_at), "The chosen event must currently be attendable").toBeGreaterThan(Date.now());
    expect(["venue_match", "exact_address"]).toContain(record!.geo_confidence);
    await nativeTarget(trigger);
    const before = await page.evaluate(() => scrollY);
    await screen(page, info, "live-today-visual-shortlist");
    await trigger.tap();
    const dialog = page.getByRole("dialog", { name: record!.title, exact: true });
    await expect(dialog).toBeVisible();
    const full = dialog.getByRole("link", { name: "Event details in Radius", exact: true });
    // Let real document prefetches settle before leaving in WebKit. Aborting
    // intercepted in-flight RSC reads can surface as engine access-control errors.
    await page.waitForLoadState("networkidle", { timeout: 10_000 });
    await full.tap();
    await expect(page).toHaveURL(new RegExp(`/events/${slug}\\?`));
    expect(new URL(page.url()).searchParams.get("returnTo")).toBe(TODAY_PATH);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(displayedTitle);
    const save = page.locator(`[data-save-ref="event:${slug}"]`).filter({ visible: true });
    await expect(save).toHaveCount(1);
    await expect(save).toBeEnabled();
    await nativeTarget(save);
    await save.tap();
    await expect(save).toHaveAttribute("aria-pressed", "true");
    await page.waitForLoadState("networkidle", { timeout: 10_000 });
    await page.getByRole("link", { name: "Back to Today", exact: true }).tap();
    await expect(page).toHaveURL(new URL(TODAY_PATH, origin).href);
    expect(new URL(page.url()).search).toBe("?in=frederick");
    await expect.poll(() => page.evaluate((position) => Math.abs(scrollY - position), before)).toBeLessThan(80);
    await page.getByRole("navigation", { name: "Primary", exact: true }).filter({ visible: true }).getByRole("link", { name: "Saved", exact: true }).tap();
    const saved = page.locator(`[id="swe-slot-${slug}"]`);
    await expect(saved).toContainText(record!.title);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(saved).toContainText(record!.title);
    await page.waitForLoadState("networkidle", { timeout: 10_000 });
    const savedOpen = saved.locator('a[href^="/events/"]').first();
    await nativeTarget(savedOpen);
    await savedOpen.tap();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(displayedTitle);
    expect(new URL(page.url()).searchParams.get("returnTo")).toBe("/my-radius");
    await expect(page.locator(`[data-save-ref="event:${slug}"]`).filter({ visible: true })).toHaveAttribute("aria-pressed", "true");
    const directions = page.getByRole("link", { name: /^Directions/ }).filter({ visible: true }).first();
    const directionHref = (await directions.getAttribute("href"))!;
    const directionUrl = new URL(directionHref);
    expect(directionUrl.hostname).toMatch(/(^|\.)(google\.com|maps\.apple\.com)$/);
    expect(directionHref).toContain(String(record!.geom.lat));
    expect(directionHref).toContain(String(record!.geom.lng));
    await nativeTarget(directions);
    await directions.tap();
    await expect.poll(() => evidence.blocked.some((url) => url.includes(directionUrl.hostname))).toBe(true);
    await page.waitForLoadState("networkidle", { timeout: 10_000 });
    await page.getByRole("link", { name: "Back to saved", exact: true }).tap();
    await expect(saved).toContainText(record!.title);
    await assertPageWidth(page);
    expect(evidence.errors).toEqual([]);
    await info.attach("live-exact-event-journey", { contentType: "application/json", body: JSON.stringify({ fixture: false, fullPageSSRExercised: true, source: origin.origin, slug, title: record!.title, startsAt: record!.starts_at, endsAt: record!.ends_at, directionHref, ...evidence }) });
  });
}

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { CURRENT_TRANSIT_STOPS } from "../src/lib/transit-static";
import { cityChangeOverlayGeoJson } from "../src/lib/map/cityChangeGeoJson";

// This checks the real guide, renderer and return links against synthetic records.
// Run against the local offline server. Browser routing cannot isolate SSR fetches.
test.use({ serviceWorkers: "block", contextOptions: { reducedMotion: "reduce" } });
test.describe.configure({ retries: 0, timeout: 60_000 });

const checkedAt = "2026-12-12T14:00:00.000Z";
const planningPath = "/api/overlays/planning";
const mobilityPath = "/api/overlays/city-mobility";
const planning = cityChangeOverlayGeoJson(
  ["Canal Street fixture", "Orchard Court fixture"].map((name, index) => ({
    id: `cof-review-test-${index}`,
    name,
    sourceId: "cof_development_review" as const,
    sourceRecordId: `test-${index}`,
    kind: "development_review" as const,
    statusLabel: "Development review · Pending",
    lifecycle: "application_pending" as const,
    constructionStatus: "not_established" as const,
    contentHash: `sha256:${String(index).repeat(64)}`,
    geometry: { type: "Point" as const, coordinates: [-77.41 + index * 0.01, 39.415] as [number, number] },
  })),
  { checkedAt, sourceStatus: "current" },
);

async function isolate(context: BrowserContext, baseURL: string) {
  const { origin, hostname, host } = new URL(baseURL);
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(hostname);
  const overlays: URL[] = [];
  await context.addCookies([
    { name: "fr_onboarded", value: "1", url: origin },
    { name: "fr_scope", value: "county", url: origin },
  ]);
  await context.routeWebSocket(url => url.host !== host, socket => { socket.close(); });
  await context.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (url.origin !== origin || !["GET", "HEAD"].includes(request.method())) {
      return route.abort("blockedbyclient");
    }
    if (path.startsWith("/api/overlays/")) overlays.push(url);
    if (path === planningPath) {
      return route.fulfill({
        contentType: "application/geo+json",
        headers: {
          "X-Radius-Source-Status": "current",
          "X-Radius-Source-Coverage": "complete",
          "X-Radius-Source-Checked-At": checkedAt,
        },
        body: JSON.stringify(planning),
      });
    }
    if (path === mobilityPath) {
      return route.fulfill({
        status: 503,
        headers: { "Cache-Control": "no-store", "Retry-After": "300" },
        json: { error: "City mobility fixture unavailable." },
      });
    }
    if (path === "/api/auth/me") return route.fulfill({ json: { user: null } });
    if (path === "/api/today/events") return route.fulfill({ json: { events: [], partial: false } });
    if (path.startsWith("/api/transit/")) {
      return route.fulfill({ json: { available: false, status: "unavailable", alerts: [], vehicles: [], predictions: [] } });
    }
    if (path.startsWith("/api/") || path.startsWith("/_vercel/")) {
      return route.fulfill({ status: 503, json: { error: "Offline fixture" } });
    }
    if (path === "/_next/image") {
      const source = url.searchParams.get("url") ?? "";
      if (!source.startsWith("/") || new URL(source, origin).origin !== origin || source.startsWith("/api/")) {
        return route.abort("blockedbyclient");
      }
    }
    return route.continue();
  });
  return overlays;
}

async function guideFor(page: Page, layer: string, from: string, heading: string) {
  await expect(page).toHaveURL(url => url.pathname === "/map"
    && url.searchParams.get("mode") === "guide"
    && url.searchParams.get("layers") === layer
    && url.searchParams.get("from") === from);
  const guide = page.getByRole("region", { name: "Local map guide", exact: true });
  await expect(guide.getByRole("heading", { level: 2, name: heading, exact: true })).toBeVisible({ timeout: 20_000 });
  return guide;
}

test("Today opens project points, keeps the filtered selection and returns to local maps", async ({ page, context, baseURL }) => {
  const overlays = await isolate(context, baseURL!);
  await page.goto("/today?in=county", { waitUntil: "domcontentloaded" });
  const proposals = page.locator("#local-maps").getByRole("link", { name: /Development proposals/ });
  await expect(proposals).toBeVisible();
  expect(overlays).toHaveLength(0);
  await proposals.click();
  const guide = await guideFor(page, "planning", "today", "Projects & applications");
  const canvas = guide.locator("[data-guide-map] canvas");
  await expect(canvas).toBeVisible({ timeout: 20_000 });
  const filter = guide.getByRole("searchbox", { name: "Filter records" });
  const canal = guide.getByRole("button", { name: /Canal Street fixture/ });
  const orchard = guide.getByRole("button", { name: /Orchard Court fixture/ });
  await expect(canal).toBeVisible();
  await expect(orchard).toBeVisible();
  await filter.fill("Orchard");
  await expect(canal).toHaveCount(0);
  await expect(guide.getByRole("status").filter({ hasText: /^1 record$/ })).toBeVisible();
  await orchard.click();
  const detail = guide.getByRole("article");
  await expect(detail.getByRole("heading", { name: "Orchard Court fixture", level: 3 })).toBeVisible();
  await expect(detail).toContainText("Development review · Pending");
  await expect(canvas).toBeVisible();
  const all = detail.getByRole("button", { name: "All records" });
  await expect(all).toBeFocused();
  await all.click();
  await expect(orchard).toBeFocused();
  await expect(filter).toHaveValue("Orchard");
  await filter.clear();
  await expect(canal).toBeVisible();
  await guide.getByRole("link", { name: "Back to Today" }).click();
  await expect(page).toHaveURL(url => url.pathname === "/today" && url.hash === "#local-maps");
  await expect(proposals).toBeVisible();
  expect(overlays.map(url => url.pathname)).toEqual([planningPath]);
});

test("an unavailable City walking layer keeps the way back to Transit", async ({ page, context, baseURL }) => {
  const overlays = await isolate(context, baseURL!);
  await page.goto("/transit#connections", { waitUntil: "domcontentloaded" });
  const sidewalks = page.locator("#connections").getByRole("link", { name: /City sidewalks/ });
  await expect(sidewalks).toBeVisible();
  expect(overlays).toHaveLength(0);
  await sidewalks.click();
  const guide = await guideFor(page, "mobility", "transit", "City walking network");
  const station = CURRENT_TRANSIT_STOPS.find(stop => stop.id === "162847")!;
  expect(new URL(page.url()).searchParams.get("at")).toBe(`${station.lat},${station.lng}`);
  await expect(guide.getByRole("status")).toHaveText("These records are unavailable right now.");
  await expect(guide.locator("[data-guide-map]")).toHaveCount(0);
  await expect(guide.getByRole("searchbox", { name: "Filter records" })).toHaveCount(0);
  const back = guide.getByRole("link", { name: "Back to Transit" });
  await expect(back).toHaveAttribute("href", "/transit#connections");
  await back.click();
  await expect(page).toHaveURL(url => url.pathname === "/transit" && url.hash === "#connections");
  await expect(sidewalks).toBeVisible();
  expect(overlays.map(url => url.pathname)).toEqual([mobilityPath]);
  expect(overlays[0].searchParams.get("detail")).toBe("network");
  const box = overlays[0].searchParams.get("bbox")?.split(",").map(Number) ?? [];
  expect(box).toHaveLength(4);
  expect((box[0] + box[2]) / 2).toBeCloseTo(station.lng, 4);
  expect((box[1] + box[3]) / 2).toBeCloseTo(station.lat, 4);
  expect(box[2] - box[0]).toBeCloseTo(0.014, 4);
  expect(box[3] - box[1]).toBeCloseTo(0.010, 4);
});

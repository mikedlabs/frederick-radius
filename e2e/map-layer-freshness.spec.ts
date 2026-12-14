import { expect, test } from "@playwright/test";

const NOW = new Date("2026-10-06T20:00:00Z");

// The browser intercepts the existing public JSON boundary. The real callers,
// refresh clock, recovery controls, and cache run unchanged. External rendering
// resources are blocked; garage-marker success is a configured-map release check.
for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 900 }]) {
  test.describe(`Map operational freshness at ${viewport.width}px`, () => {
    test.use({ viewport });
    test("the legacy Radius view keeps older events visible with dated recovery", async ({ page }) => {
      test.setTimeout(60_000);
      await page.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        if (["localhost", "127.0.0.1"].includes(url.hostname)) await route.continue();
        else await route.abort("blockedbyclient");
      });
      await page.clock.install({ time: NOW });
      let eventChecks = 0;
      let failEvents = false;
      let snapshotAt = NOW.toISOString();
      await page.route("**/api/map/layers?*", async (route) => {
        const group = new URL(route.request().url()).searchParams.get("groups")!;
        if (group === "events") {
          eventChecks += 1;
          if (failEvents) { await route.fulfill({ status: 503, body: "Unavailable" }); return; }
        }
        await route.fulfill({ json: {
          sourceHealth: { [group]: { status: "current", unavailable: [], asOf: snapshotAt } },
          ...(group === "events" ? { weekEvents: [{ slug: "radius-test-event", title: `Radius event ${eventChecks}`, starts_at: "2026-10-06T21:00:00Z", venue_name: "Test hall", category: "arts", lng: -77.4105, lat: 39.4143 }] } : {}),
        } });
      });
      await page.goto("/map?mode=radius", { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("link", { name: /Radius event 1/ })).toBeVisible({ timeout: 30_000 });
      failEvents = true;
      await page.clock.fastForward(300_100);
      const notice = page.getByRole("status", { name: "Current Radius data" });
      await expect(notice).toContainText("could not be updated");
      await expect(notice).toContainText("Last snapshot: Oct 6, 4:00 PM.");
      await expect(page.getByRole("link", { name: /Radius event 1/ })).toBeVisible();
      failEvents = false;
      snapshotAt = new Date(NOW.getTime() + 300_100).toISOString();
      if (viewport.width < 768) await page.getByRole("button", { name: "Adjust the radius" }).click();
      await notice.getByRole("button", { name: "Check again" }).click();
      await expect(notice).toHaveCount(0);
      await expect(page.getByRole("link", { name: /Radius event 3/ })).toBeVisible();
      expect(eventChecks).toBe(3);
    });

    test("keeps readable recovery and bounded refresh when the renderer is unavailable", async ({ page, baseURL }) => {
      test.setTimeout(60_000);
      if (!baseURL || !["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname)) {
        throw new Error("The parking fallback fixture requires a loopback application server.");
      }
      const origin = new URL(baseURL).origin;
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.clock.install({ time: NOW });
      await page.addInitScript(() => {
        localStorage.setItem("fr_map_location_intro_v1", "dismissed");
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
          if (/webgl/.test(type)) return null;
          return original.call(this, type as "2d", ...args);
        } as typeof original;
      });
      let snapshotAt = NOW.toISOString();
      const requests: string[] = [];
      const place = {
        slug: "parking-test-cafe", name: "Test Café", category: "coffee", municipality: "frederick",
        geom: { lat: 39.4143, lng: -77.4105 }, subcategories: [], source: "manual",
        is_verified: false, open_status: { state: "unknown" },
      };
      await page.route("**/*", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin || request.method() !== "GET") return route.abort("blockedbyclient");
        if (url.pathname === "/api/map/places") {
          return route.fulfill({ json: { generatedAt: snapshotAt, places: [place] } });
        }
        if (url.pathname.startsWith("/api/") || url.pathname === "/_next/image") {
          return route.fulfill({ status: 503, json: { error: "Optional transport unavailable" } });
        }
        return route.continue();
      });
      await page.route("**/api/map/layers?*", async (route) => {
        const group = new URL(route.request().url()).searchParams.get("groups")!;
        requests.push(group);
        await route.fulfill({ json: {
          sourceHealth: { [group]: { status: "current", unavailable: [], asOf: snapshotAt } },
          ...(group === "signals" ? { smartSignals: { conditionsStatus: "current", activeWeatherAlert: false, marketsOpenTodayCount: 0, roadsTrendingLongerCount: 0 } } : {}),
        } });
      });
      await page.goto("/map?show=parking&at=39.4143,-77.4105", { waitUntil: "domcontentloaded" });
      await expect(page.locator('[data-sovereign-webgl-map="unavailable"]')).toBeVisible({ timeout: 30_000 });
      const fallback = page.locator(viewport.width < 1024 ? "[data-spatial-bottom-sheet]" : "[data-spatial-command-deck]");
      if (viewport.width < 1024) await expect(fallback).toHaveAttribute("data-sheet-snap", "expanded");
      await expect(fallback.locator('[data-spatial-venue-row="parking-test-cafe"]')).toContainText(place.name);
      await expect(page.getByRole("button", { name: /Search venues, events/ })).toBeVisible();
      const garageLink = fallback.getByRole("link", { name: "Compare downtown garages" });
      await expect(garageLink).toBeVisible();
      await expect(garageLink).toHaveAttribute("href", "/parking");
      expect((await garageLink.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      await expect.poll(() => requests.filter((group) => group === "parking").length).toBe(1);
      snapshotAt = new Date(NOW.getTime() + 60_100).toISOString();
      await page.clock.fastForward(60_100);
      await expect.poll(() => requests.filter((group) => group === "parking").length).toBe(2);
      expect(requests.filter((group) => group === "context")).toHaveLength(1);
      expect(requests.every((group) => ["context", "parking"].includes(group))).toBe(true);
      test.info().annotations.push({ type: "proof-bound", description: "Guarded local fallback: garage-marker success requires configured-map release acceptance; actual selection and active-layer lifecycle are covered by component/caller tests." });
      await page.screenshot({ path: test.info().outputPath(`map-fallback-${viewport.width}.png`), fullPage: true });
      await garageLink.click();
      await expect(page).toHaveURL(/\/parking$/);
      await expect(page.getByRole("heading", { name: "Downtown parking", exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "Parking map", exact: true })).toHaveAttribute("href", "/map?show=parking");
      const checksAfterLeaving = requests.length;
      await page.clock.fastForward(120_000);
      expect(requests).toHaveLength(checksAfterLeaving);
    });
  });
}

test("the Coffee link narrows the fallback list and clears without losing the town", async ({ page, baseURL }) => {
  if (!baseURL || !["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname)) throw new Error("Local fixtures only");
  await page.setViewportSize({ width: 320, height: 680 });
  const places = [["cafe", "coffee"], ["grove", "park"]].map(([slug, category]) => ({
    slug, name: slug, category, municipality: "frederick", subcategories: [], source: "manual",
    geom: { lat: 39.4143, lng: -77.4105 }, is_verified: false, open_status: { state: "unknown" },
  }));
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== new URL(baseURL).origin || request.method() !== "GET") return route.abort();
    if (url.pathname === "/api/map/places") return route.fulfill({ json: { generatedAt: new Date().toISOString(), places } });
    if (url.pathname.startsWith("/api/") || url.pathname === "/_next/image") return route.fulfill({ status: 503, json: {} });
    return route.continue();
  });
  await page.goto("/map?intent=coffee&in=frederick&snap=expanded", { waitUntil: "domcontentloaded" });
  const list = page.locator("[data-spatial-bottom-sheet]");
  await expect(list.locator('[data-spatial-venue-row="cafe"]')).toBeVisible();
  await expect(list.locator('[data-spatial-venue-row="grove"]')).toHaveCount(0);
  await list.getByRole("button", { name: "Clear filter for Coffee" }).click();
  await expect(list.locator('[data-spatial-venue-row="grove"]')).toBeVisible();
  const query = new URL(page.url()).searchParams;
  expect(query.has("intent")).toBe(false);
  expect(query.get("in")).toBe("frederick");
});

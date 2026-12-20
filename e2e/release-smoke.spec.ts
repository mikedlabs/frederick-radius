import { expectPhoneMapReady } from "./phone-map-ready";
import { showHeaderTools } from "./today-controls";
import { expect, test, type Page, type Request } from "@playwright/test";
import { findErrorBoundaryMarker } from "./error-boundary-markers";

/**
 * Compact release gate for the surfaces that join Frederick Radius together.
 *
 * The full UX and visual workflows are on-demand. This smaller matrix runs
 * run against `next build && next start` on every pull request so a page that
 * compiles but hydrates, renders, or routes incorrectly cannot ship.
 */
const ROUTES = [
  "/",
  "/today",
  "/map",
  "/events",
  "/ask",
  "/transit",
  "/my-radius",
  "/places/brewers-alley-frederick",
] as const;

const EXPECTED_FAIL_SOFT_RESPONSES = new Set([
  // The map has a committed static transit network and deliberately keeps
  // working when the optional runtime shape service is not configured.
  "503 /api/transit/shapes",
]);

const EXPECTED_NAVIGATION_ABORTS = [
  // Local map results render immediately; these optional enrichments can still
  // be in flight when the user opens a result or leaves its sheet.
  /^\/api\/search$/,
  /^\/api\/places\/map-card\//,
  // The calm map probes this optional live layer so its options door can show
  // honest availability. Leaving the map may cancel that no-store request;
  // it carries no user state and LiveRotorcraft already fails soft.
  /^\/api\/aviation\/rotorcraft$/,
  // A place sheet can still be painting its optional static preview when the
  // user follows the full-page link. Navigation cancels that image request;
  // real HTTP failures remain covered by the response-status guard above.
  /^\/api\/static-map$/,
  // The map catalog and selected overlay are read-only GETs. Opening a place
  // page may cancel either request, and returning to the map starts a fresh
  // request from the restored URL state. The journey assertions below prove
  // that the search, layer, camera, and selected place all survive; completed
  // 5xx responses remain release-blocking through the response guard above.
  /^\/api\/map\/places$/,
  // Deferred map groups are read-only and session-deduped. Navigating to a
  // place page can cancel a context/layer request that the old map no longer
  // needs; completed server failures remain release-blocking above.
  /^\/api\/map\/layers$/,
  /^\/api\/overlays\/parks$/,
];

const VIEWPORTS = [
  { label: "phone", width: 390, height: 844 },
  { label: "desktop", width: 1440, height: 900 },
] as const;

function trackDepartingMapResources(page: Page, appOrigin: string) {
  const pending = new Map<Request, string>();
  const departing = new WeakSet<Request>();
  page.on("request", (request) => {
    const url = new URL(request.url());
    const from = new URL(page.url()).pathname;
    const fromMap = from === "/map";
    const fromPlace = from.startsWith("/places/");
    if (url.origin !== appOrigin || !(fromMap || fromPlace) || request.frame() !== page.mainFrame()) return;
    const resource = `${request.method()} ${request.resourceType()} ${url.pathname}`;
    const statusRead = resource === "GET fetch /api/pulse/status" || (fromMap && resource === "GET fetch /api/transit/alerts");
    const placeAccessory = fromPlace && (
      resource === "GET fetch /api/auth/me" ||
      resource === "GET image /api/place-photo" ||
      resource === "POST ping /api/track"
    );
    if (statusRead || placeAccessory) {
      pending.set(request, from);
      return;
    }
    if (!request.isNavigationRequest() || request.resourceType() !== "document") return;
    // A full-document departure can cancel a mounted status/identity read,
    // thumbnail or unsent analytics beacon. Match the actual outstanding
    // request; identical failures on the new page must still surface.
    const leavesMap = fromMap && url.pathname.startsWith("/places/");
    const returnsToMap = fromPlace && url.pathname === "/map";
    if (!(leavesMap || returnsToMap)) return;
    for (const [read, owner] of pending) {
      if (owner === from) departing.add(read);
    }
  });
  page.on("requestfinished", (request) => pending.delete(request));
  page.on("requestfailed", (request) => pending.delete(request));
  return departing;
}

function installRuntimeGuards(
  page: Page,
  appOrigin: string,
  options: {
    allowBasemapNavigationAbort?: boolean;
    allowOptimizedImageNavigationAbort?: boolean;
    allowMapDetailNavigationAbort?: boolean;
    verifyNearbyThumbnailFallback?: boolean;
    nearbyDetailPath?: string;
  } = {},
) {
  const issues: string[] = [];
  const thumbnailRateLimits = new Map<string, string>();
  const verifiedThumbnailResponses = new Set<string>();
  const checkingNearby = () => options.verifyNearbyThumbnailFallback ||
    (options.nearbyDetailPath !== undefined && new URL(page.url()).pathname === options.nearbyDetailPath);
  const deferredResourceErrors: Array<{ source: string; text: string }> = [];
  const departingMapResources = options.allowMapDetailNavigationAbort
    ? trackDepartingMapResources(page, appOrigin)
    : undefined;

  page.on("pageerror", (error) => {
    issues.push(`pageerror: ${error.message}`);
  });

  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const source = message.location().url;
    const text = message.text();
    const externalSource =
      source && new URL(source, appOrigin).origin !== appOrigin;
    // Ignore only resource/network noise from a third-party origin. Runtime
    // exceptions raised by an external SDK remain release-blocking.
    if (
      externalSource &&
      /Failed to load resource|ERR_|blocked by|network error/i.test(text)
    ) {
      return;
    }
    if (!source && /Failed to load resource/i.test(text)) return;
    if (checkingNearby() && /Failed to load resource/i.test(text) && /\b429\b/.test(text)) {
      deferredResourceErrors.push({ source: new URL(source, appOrigin).href, text });
      return;
    }
    issues.push(`console.error: ${text}`);
  });

  page.on("response", (response) => {
    const url = new URL(response.url());
    if (checkingNearby() && response.status() === 429
      && response.request().method() === "GET"
      && response.request().resourceType() === "image"
      && url.origin === appOrigin && url.pathname === "/_next/image") {
      try {
        const upstream = new URL(url.searchParams.get("url") ?? "");
        if (upstream.protocol === "https:" && upstream.hostname === "thumb.wikimedia.org"
          && upstream.pathname.startsWith("/wikipedia/commons/thumb/")) {
          verifiedThumbnailResponses.delete(url.href);
          thumbnailRateLimits.set(url.href, url.searchParams.get("url")!);
        }
      } catch { /* An invalid or local image remains a runtime failure. */ }
    }
    if (url.origin === appOrigin && response.status() >= 500) {
      const failure = `${response.status()} ${url.pathname}`;
      if (!EXPECTED_FAIL_SOFT_RESPONSES.has(failure)) issues.push(failure);
    }
  });

  page.on("requestfailed", (request) => {
    const url = new URL(request.url());
    const failure = request.failure()?.errorText ?? "request failed";
    const canceledRscPrefetch =
      url.searchParams.has("_rsc") &&
      /ERR_ABORTED|NS_BINDING_ABORTED/i.test(failure);
    const documentedNavigationAbort =
      /ERR_ABORTED|NS_BINDING_ABORTED/i.test(failure) &&
      EXPECTED_NAVIGATION_ABORTS.some((pattern) => pattern.test(url.pathname));
    // This is enabled only for the explicit map → place → map journey below.
    // Its two client navigations can cancel an in-flight optimized hero image;
    // HTTP image failures still reach the response-status guard above.
    const optimizedImageNavigationAbort =
      options.allowOptimizedImageNavigationAbort === true &&
      url.pathname === "/_next/image" &&
      /ERR_ABORTED|NS_BINDING_ABORTED/i.test(failure);
    // PMTiles uses bounded range requests. Leaving and then restoring the map
    // can cancel ranges that the previous renderer no longer needs. A missing
    // or broken basemap still fails the map render checks and response guard.
    const basemapNavigationAbort =
      options.allowBasemapNavigationAbort === true &&
      url.pathname === "/basemap/frederick-county.pmtiles" &&
      /ERR_ABORTED|NS_BINDING_ABORTED/i.test(failure);
    // The explicit map → place → map journey performs two verified client
    // navigations. A chunk preload owned by the page being left can be
    // canceled after the destination has already committed; the assertions
    // below still prove that both destinations hydrate and restore state.
    const staleChunkNavigationAbort =
      options.allowOptimizedImageNavigationAbort === true &&
      url.pathname.startsWith("/_next/static/chunks/") &&
      /ERR_ABORTED|NS_BINDING_ABORTED/i.test(failure);
    // The explicit map journey can leave while the optional place-sheet
    // hydration GET is in flight. It writes no state; HTTP failures and the
    // exact selected-place return assertions still remain blocking.
    const placeHydrationNavigationAbort =
      options.allowMapDetailNavigationAbort === true &&
      request.method() === "GET" &&
      (url.pathname === "/api/places/by-slugs" ||
        url.pathname === "/api/civic/telemetry") &&
      /ERR_ABORTED|NS_BINDING_ABORTED/i.test(failure);
    const departingMapResourceAbort =
      departingMapResources?.has(request) && /ERR_ABORTED|NS_BINDING_ABORTED/i.test(failure);
    if (
      url.origin === appOrigin &&
      !canceledRscPrefetch &&
      !documentedNavigationAbort &&
      !optimizedImageNavigationAbort &&
      !basemapNavigationAbort &&
      !staleChunkNavigationAbort &&
      !placeHydrationNavigationAbort &&
      !departingMapResourceAbort
    ) {
      issues.push(`${failure} ${url.pathname}`);
    }
  });

  return {
    async assertHealthy(label: string) {
      // A throttled external illustration is safe only after its actual
      // component has removed the failed image. API/script/local image errors
      // are never classified as handled by this response + DOM proof.
      for (const [responseUrl, upstream] of thumbnailRateLimits) {
        if (verifiedThumbnailResponses.has(responseUrl)) continue;
        await expect.poll(() => page.locator("[data-nearby-thumbnail-failed]")
          .evaluateAll((elements) => elements.map((element) => element.getAttribute("data-nearby-thumbnail-failed"))),
        { message: `${upstream} must collapse to its real thumbnail fallback` }).toContain(upstream);
        const marker = page.locator(`[data-nearby-thumbnail-failed=${JSON.stringify(upstream)}]`).first();
        const article = marker.locator("..");
        await expect(article.locator('a[href^="https://en.wikipedia.org/wiki/"]')).toBeVisible();
        await expect(article.locator("img")).toHaveCount(0);
        await expect(article.locator("p")).not.toBeEmpty();
        verifiedThumbnailResponses.add(responseUrl);
      }
      await test.info().attach("nearby-thumbnail-runtime-evidence", {
        contentType: "application/json",
        body: Buffer.from(JSON.stringify({ verifiedFallbacks: [...verifiedThumbnailResponses].map((url) => thumbnailRateLimits.get(url)), applicationIssues: issues, observedResourceConsoleErrors: deferredResourceErrors }, null, 2)),
      });
      if (process.env.FR_EXPECT_NEARBY_THUMBNAILS === "1" && options.verifyNearbyThumbnailFallback) {
        expect(thumbnailRateLimits.size, "Controlled browser proof must exercise actual thumbnail failures").toBeGreaterThan(0);
      }
      // Drain after every awaited DOM/evidence check so late unrelated
      // resource failures cannot disappear during fallback verification.
      for (const { source, text } of deferredResourceErrors) {
        if (!verifiedThumbnailResponses.has(source)) issues.push(`console.error: ${text}`);
      }
      expect(verifiedThumbnailResponses.size, "Every 429 needs its own observed fallback").toBe(thumbnailRateLimits.size);
      expect(issues, label).toEqual([]);
    },
  };
}

for (const viewport of VIEWPORTS) {
  test.describe(`production release smoke · ${viewport.label}`, () => {
    test.use({
      viewport: { width: viewport.width, height: viewport.height },
      serviceWorkers: "block",
    });

    for (const route of ROUTES) {
      test(`${route} renders its real connected surface`, async ({
        page,
        baseURL,
      }) => {
        test.setTimeout(120_000);
        const appOrigin = new URL(baseURL ?? "http://localhost:3010").origin;
        const guard = installRuntimeGuards(page, appOrigin, {
          verifyNearbyThumbnailFallback: route === "/places/brewers-alley-frederick",
        });

        if (route === "/places/brewers-alley-frederick") {
          // Optional landmark illustration availability must never decide an
          // app release. Exercise the exact Wikimedia outage deterministically
          // when this supporting context is present; do not substitute its
          // article data, page, JavaScript, or other application responses.
          await page.route("**/_next/image?**", async (imageRoute) => {
            const url = new URL(imageRoute.request().url());
            try {
              const upstream = new URL(url.searchParams.get("url") ?? "");
              if (imageRoute.request().resourceType() === "image"
                && upstream.protocol === "https:" && upstream.hostname === "thumb.wikimedia.org"
                && upstream.pathname.startsWith("/wikipedia/commons/thumb/")) {
                return imageRoute.fulfill({ status: 429, contentType: "text/plain", body: "Controlled optional-thumbnail rate limit" });
              }
            } catch { /* Keep unrelated image and application responses real. */ }
            return imageRoute.continue();
          });
        }

        const navigationStartedAt = Date.now();
        const response = await page.goto(route, {
          waitUntil: "domcontentloaded",
          timeout: 90_000,
        });
        expect(response?.status(), `${route} should serve HTTP 200`).toBe(200);
        const requestedUrl = new URL(route, appOrigin);
        const finalUrl = new URL(page.url());
        expect(
          finalUrl.pathname,
          `${route} should not be replaced by the legacy beta wall`,
        ).toBe(route === "/" ? "/today" : requestedUrl.pathname);
        expect(finalUrl.search, `${route} should preserve its requested query`).toBe(
          requestedUrl.search,
        );

        if (route === "/map" && viewport.label === "phone") {
          await expectPhoneMapReady(page, navigationStartedAt);
        }
        await page.waitForTimeout(1_000);
        const main = page.locator("main").first();
        await expect(main, `${route} should show its main content`).toBeVisible();
        await expect(
          page.locator("main h1"),
          `${route} should expose one page heading`,
        ).toHaveCount(1);

        const mainText = (await main.innerText()).replace(/\s+/g, " ").trim();
        expect(
          mainText.length,
          `${route} should render meaningful content`,
        ).toBeGreaterThan(20);

        const errorMarker = findErrorBoundaryMarker(await page.textContent("body"));
        expect(
          errorMarker,
          `${route} rendered an error boundary: ${errorMarker ?? ""}`,
        ).toBeNull();

        const geometry = await page.evaluate(() => ({
          clientWidth: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
        }));
        expect(
          geometry.scrollWidth,
          `${route} should not overflow horizontally at ${viewport.width}px`,
        ).toBeLessThanOrEqual(geometry.clientWidth + 1);

        if (route === "/today") {
          const primary = page.getByRole("navigation", { name: "Primary" });
          for (const destination of ["Today", "Map", "Events", "Saved"]) {
            await expect(
              primary.getByRole("link", { name: destination, exact: true }),
            ).toBeVisible();
          }
          const header = page.locator("header").first();
          await expect(header.getByRole("link", { name: "Find a place, service, event, or answer" }))
            .toHaveAttribute("href", "/search");
          const countyStatus = header.locator("[data-pulse-indicator]");
          await expect(countyStatus).toHaveCount(1);
          await expect(countyStatus).toHaveAttribute("href", "/pulse");
          await expect(countyStatus).toHaveAttribute("aria-label", /^County status:/);
          await expect(countyStatus).toBeVisible();
          const compact = viewport.width >= 320 && viewport.width < 640;
          if (compact) {
            await expect(countyStatus.locator("svg")).toBeVisible();
            await expect(countyStatus.locator("[data-pulse-mobile-state], [data-pulse-short-state]").filter({ visible: true })).toHaveCount(1);
          } else {
            await expect(countyStatus.getByText("County status", { exact: true }).filter({ visible: true })).toBeVisible();
          }
          await expect.poll(async () => {
            const label = await countyStatus.getAttribute("aria-label");
            if (label === "County status: Clear in checked feeds. No active alerts.") {
              const qualifiedClear = countyStatus.getByText(compact ? "Status" : "Clear in checked feeds", { exact: true }).filter({ visible: true });
              return (await qualifiedClear.count()) === 1 && (await countyStatus.getAttribute("data-pulse-state")) === "ready";
            }
            return /^County status: (?:checking live feeds\.|Unable to verify\. Current alerts cannot be confirmed right now\.)$/.test(label ?? "")
              || /^County status: (?:checking live feeds|Unable to verify)\. Earlier report had \d+ alerts?, and current alerts (?:are not yet verified|cannot be confirmed right now)\.$/.test(label ?? "")
              || /^County status: (?:Urgent|Advisory)\. \d+ alerts? reported(?:, with some sources unavailable)?\.$/.test(label ?? "");
          }).toBe(true);
          await showHeaderTools(page);
        }

        if (route === "/events") {
          await expect(
            page.getByRole("group", { name: "When" }),
          ).toBeVisible();
        }

        if (route === "/ask") {
          await expect(
            page.getByRole("textbox", { name: "Ask Radius" }),
          ).toBeVisible();
          await expect(page.locator('form[aria-label="Ask Radius"]')).toBeVisible();
        }

        await guard.assertHealthy(`${route} browser runtime failures`);
      });
    }
  });
}

test.describe("outside app route-group hard navigation", () => {
  test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });

  test.beforeEach(async ({ context, baseURL }) => {
    const origin = new URL(baseURL ?? "http://localhost:3010");
    if (!["http:", "https:"].includes(origin.protocol)
      || !["localhost", "127.0.0.1"].includes(origin.hostname)) {
      throw new Error("Route-topology acceptance may run only against the owned loopback server.");
    }
    // This regression needs real local HTML, CSS and JavaScript only. Do not
    // transmit telemetry, invoke APIs, proxy remote images or submit forms.
    await context.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      return url.origin === origin.origin
        && ["GET", "HEAD"].includes(request.method())
        && !url.pathname.startsWith("/api/")
        && request.resourceType() !== "image"
        ? route.continue() : route.abort("blockedbyclient");
    });
  });

  for (const destination of [
    { path: "/offline", heading: "No connection" },
  ]) {
    test(`${destination.path} keeps its own page outside app chrome`, async ({ page }) => {
      const response = await page.goto(destination.path, { waitUntil: "domcontentloaded" });
      expect(response?.status()).toBe(200);
      expect(new URL(page.url()).pathname).toBe(destination.path);
      await expect(page.locator("main")).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1, name: destination.heading, exact: true })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Primary", exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "More tools", exact: true })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Open tools", exact: true })).toHaveCount(0);
      await expect(page.locator(".app-paper-fx")).toHaveCount(0);
    });
  }

  test("an unknown destination retains the actual 404 page", async ({ page }) => {
    const response = await page.goto("/__radius_unknown_route__", { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(404);
    await expect(page.locator("main")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1, name: "That page isn't here.", exact: true })).toBeVisible();
  });
});

test.describe("Today hydration clock boundary", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
  });

  test("keeps the first client render stable when its clock crosses a minute", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const appOrigin = new URL(baseURL ?? "http://localhost:3010").origin;
    const guard = installRuntimeGuards(page, appOrigin);

    // ISR HTML and the browser never share an exact wall clock. Move the
    // browser ninety seconds ahead so any Today client component that reads
    // Date during its first render crosses a minute boundary relative to the
    // server. Live labels must use a server timestamp or wait until mount;
    // otherwise React reports hydration error #418 here.
    await page.addInitScript(({ offsetMs }) => {
      const NativeDate = window.Date;
      const OffsetDate = new Proxy(NativeDate, {
        apply(target, thisArg, args) {
          return Reflect.apply(
            target,
            thisArg,
            args.length > 0 ? args : [target.now() + offsetMs],
          );
        },
        construct(target, args) {
          return Reflect.construct(
            target,
            args.length > 0 ? args : [target.now() + offsetMs],
          );
        },
      });
      Object.defineProperty(window, "Date", {
        configurable: true,
        value: OffsetDate,
      });
    }, { offsetMs: 90_000 });

    const response = await page.goto("/today", {
      waitUntil: "domcontentloaded",
      timeout: 90_000,
    });
    expect(response?.status()).toBe(200);
    await expect(page.locator("main h1")).toHaveCount(1);
    // TodayCard has two legitimate resolved states: live forecast content and
    // the truthful weather-unavailable recovery. Either proves the Suspense
    // boundary completed without a hydration crash; the runtime guard below
    // still fails this test on an actual client error.
    // A streamed, hidden Suspense fragment can briefly repeat a label.
    // Require exactly one accessible region in the mounted weather slot.
    const weather = page.locator("[data-today-weather]").getByRole("region", {
      name: /^(Today in Frederick|Weather unavailable)$/,
    });
    await expect(weather).toHaveCount(1);
    await expect(weather).toBeVisible();
    const readyCollapsibles = page.locator(
      '[data-collapsible-interaction-ready="true"]',
    );
    await expect(readyCollapsibles.first()).toBeAttached();
    expect(await readyCollapsibles.count()).toBeGreaterThan(0);

    await guard.assertHealthy("Today browser runtime failures across clock drift");
  });
});

test("map search keeps its exact state through place details and Back", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const appOrigin = new URL(baseURL ?? "http://localhost:3010").origin;
  const guard = installRuntimeGuards(page, appOrigin, {
    allowBasemapNavigationAbort: true,
    allowOptimizedImageNavigationAbort: true,
    allowMapDetailNavigationAbort: true,
    nearbyDetailPath: "/places/gravel-and-grind-frederick",
  });

  await page.goto(
    "/map?c=-77.4100,39.4150,12.4&show=transit&layers=parks&q=Gravel",
    { waitUntil: "domcontentloaded", timeout: 90_000 },
  );

  const sheet = page.locator("[data-spatial-bottom-sheet]");
  await expect(sheet).toBeVisible({ timeout: 30_000 });
  const row = sheet.locator(
    '[data-spatial-venue-row="gravel-and-grind-frederick"]',
  );
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.click();
  const selected = sheet.locator(
    '[data-spatial-selected-venue="gravel-and-grind-frederick"]',
  );
  await expect(selected).toBeVisible();

  await selected.getByRole("button", { name: "Details", exact: true }).click();
  const fullPage = page.getByRole("link", { name: /Place details in Radius/ });
  // The map warms this lazy sheet after first paint. Keep a bounded cold-start
  // allowance for a saturated CI runner while still failing a genuinely stuck
  // loader well inside the journey's release timeout.
  await expect(fullPage).toBeVisible({ timeout: 10_000 });
  const fullPageHref = await fullPage.getAttribute("href");
  expect(fullPageHref).toBeTruthy();
  const returnTo = new URL(
    fullPageHref!,
    "https://frederick-radius.test",
  ).searchParams.get("returnTo");
  expect(returnTo).toBeTruthy();

  const mapState = new URL(returnTo!, "https://frederick-radius.test");
  expect(mapState.pathname).toBe("/map");
  expect(mapState.searchParams.get("c")).toBeTruthy();
  expect(mapState.searchParams.get("show")).toBe("transit");
  expect(mapState.searchParams.get("layers")).toBe("parks");
  expect(mapState.searchParams.get("q")).toBe("Gravel");
  expect(mapState.searchParams.get("place")).toBe(
    "gravel-and-grind-frederick",
  );

  await fullPage.click();
  const back = page.getByRole("link", { name: "Back to map" });
  await expect(back).toHaveAttribute("href", returnTo!);
  // Check the real decorative images while the place still owns their DOM.
  // Back unmounts this list, so a later console error alone cannot prove recovery.
  await expect(page).toHaveURL(/\/places\/gravel-and-grind-frederick\?/);
  const nearbyImages = page.locator('li:has(a[href^="https://en.wikipedia.org/wiki/"]) > img');
  await expect.poll(() => nearbyImages.evaluateAll((images) => images.every((image) =>
    image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0,
  )), { message: "Nearby images must load or yield to their linked article", timeout: 10_000 }).toBe(true);
  await guard.assertHealthy("place runtime before Back");
  await back.click();
  await expect
    .poll(() => {
      const url = new URL(page.url());
      return `${url.pathname}${url.search}${url.hash}`;
    })
    .toBe(returnTo);
  await expect(
    sheet.locator('[data-spatial-selected-venue="gravel-and-grind-frederick"]'),
  ).toBeVisible();
  await sheet.getByRole("button", { name: "Clear selected venue" }).click();
  await expect(sheet.locator("[data-spatial-active-query]")).toContainText(
    "Gravel",
  );
  await guard.assertHealthy("map -> place -> map runtime failures");
});

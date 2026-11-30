import { expect, test, type Locator, type Page } from "@playwright/test";
import catalog from "../src/data/places-client.json";
import { curatedPhotoUrl, getLandmarkPhoto } from "../src/lib/integrations/wikimedia";
import { getOwnedPlacePhoto } from "../src/lib/owned-place-photos";

const fallbackSlug = "rose-hill-manor-park-museums-frederick";
const creekSlug = "carroll-creek-linear-park-frederick";
const places = [fallbackSlug, creekSlug].map((slug) => catalog.find((place) => place.slug === slug)!);
const returnTo = "/search?q=park&in=frederick&kind=place";
const mapUrl = `/map?q=park&in=frederick&returnTo=${encodeURIComponent(returnTo)}`;

/** Real compiled SpatialInstrumentOverlay + SpatialCommandDeck photo cards,
 * local reviewed Commons and owned photograph registries, and attribution links.
 * WebGL is unavailable by design; all paid/provider image traffic stays blocked. */
async function installSelectedBoundary(page: Page, baseURL: string | undefined) {
  if (!baseURL || !["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname)) {
    throw new Error("Selected-photo geometry checks require a loopback server.");
  }
  const localWebKit = page.context().browser()?.browserType().name() === "webkit"
    && new URL(baseURL).protocol === "http:";
  const localCspAdjustments: Array<{ before: string; after: string }> = [];
  const curated = getLandmarkPhoto(fallbackSlug)!;
  const owned = getOwnedPlacePhoto(creekSlug)!;
  expect(curated).not.toBeNull();
  expect(owned).not.toBeNull();
  expect(curated.preferLocal).toBe(true);
  const commonsSrc = curatedPhotoUrl(curated, 720);
  expect(commonsSrc).toBe(curated.localSrc);
  expect(commonsSrc.startsWith("/place-photos/")).toBe(true);

  const googleRequests: string[] = [];
  const metadataRequests: string[] = [];

  await page.addInitScript(() => {
    localStorage.setItem("fr_map_location_intro_v1", "dismissed");
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
      if (/webgl/.test(type)) return null;
      return original.call(this, type as "2d", ...args);
    } as typeof original;
  });

  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!["localhost", "127.0.0.1"].includes(url.hostname)) {
      return route.abort("blockedbyclient");
    }
    if (localWebKit && url.origin === new URL(baseURL).origin
      && request.method() === "GET" && request.isNavigationRequest() && request.resourceType() === "document") {
      const response = await route.fetch();
      const headers = response.headers();
      if (headers["content-security-policy"]) {
        const before = headers["content-security-policy"];
        headers["content-security-policy"] = before.split(";")
          .filter((part) => part.trim().toLowerCase() !== "upgrade-insecure-requests").join(";");
        if (before !== headers["content-security-policy"]) {
          localCspAdjustments.push({ before, after: headers["content-security-policy"] });
        }
      }
      return route.fulfill({ response, headers });
    }
    if (url.pathname === "/api/map/places") {
      return route.fulfill({
        json: {
          generatedAt: new Date().toISOString(),
          places: places.map((place) => ({
            slug: place.slug,
            name: place.name,
            category: place.category,
            geom: place.geom,
            municipality: place.municipality,
            source: place.source,
            is_verified: place.is_verified,
            field_notes: place.field_notes,
            short_blurb: place.short_blurb,
            primary_type: place.primary_type,
            open_status: { state: "unknown" },
          })),
        },
      });
    }
    if (url.pathname === "/api/place-photo") {
      googleRequests.push(url.href);
      return route.abort("blockedbyclient");
    }
    if (url.pathname.startsWith("/api/places/map-card/")) {
      metadataRequests.push(url.pathname);
      return route.fulfill({ status: 503, json: { error: "Disabled in local zero-paid-API fixture" } });
    }
    if (url.pathname.startsWith("/api/")) {
      return route.fulfill({ status: 503, json: { error: "Optional source unavailable in local layout fixture" } });
    }
    if (request.method() === "GET") return route.continue();
    return route.abort("blockedbyclient");
  });

  return { curated, owned, commonsSrc, googleRequests, metadataRequests, localCspAdjustments };
}

async function assert44Reachable(control: Locator) {
  await control.evaluate((element) => {
    element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
  });
  await expect(control).toBeVisible();
  await expect.poll(() => control.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    const points = [[x, y], [x - 21.5, y], [x + 21.5, y], [x, y - 21.5], [x, y + 21.5]];
    return {
      large: rect.width >= 44 && rect.height >= 44,
      hit: points.every(([px, py]) => px >= 0 && py >= 0 && px < innerWidth && py < innerHeight && element.contains(document.elementFromPoint(px, py))),
    };
  })).toEqual({ large: true, hit: true });
}

async function assertRealImage(image: Locator, source: "curated" | "owned") {
  await expect(image).toHaveAttribute("data-spatial-photo-state", "ready");
  await expect(image).toHaveAttribute("data-spatial-photo-source", source);
  await expect.poll(() => image.evaluate((element) => {
    const img = element as HTMLImageElement;
    return img.complete && img.naturalWidth > 1 && img.naturalHeight > 1;
  })).toBe(true);
}

async function assertSelectedCard(card: Locator, slug: string, name: string) {
  await expect(card.locator("button a, button button, a button")).toHaveCount(0);
  for (const control of [
    card.getByRole("button", { name: "Clear selected venue", exact: true }),
    card.getByRole("button", { name: "Details", exact: true }),
    card.getByRole("link", { name: "Open Guide", exact: true }),
    card.getByRole("link", { name: `Directions to ${name}`, exact: true }),
    card.locator(`button[data-save-ref="place:${slug}"]`),
    card.getByRole("button", { name: /^(?:Loop|In Loop)$/ }),
  ]) {
    await assert44Reachable(control);
  }
  const geometry = await card.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return {
      left: box.left,
      right: box.right,
      width: innerWidth,
      height: innerHeight,
      horizontalOverflow: element.scrollWidth > element.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth,
    };
  });
  expect(geometry.left).toBeGreaterThanOrEqual(0);
  expect(geometry.right).toBeLessThanOrEqual(geometry.width + 1);
  expect(geometry.horizontalOverflow).toBe(false);
  return geometry;
}

for (const viewport of [{ width: 320, height: 568 }, { width: 375, height: 667 }]) {
  test.describe(`Full selected map photo card at ${viewport.width}px`, () => {
    test.use({ viewport });
    test("reviewed local Commons leads with attribution and owned imagery preserves history with zero paid requests", async ({ page, baseURL }, testInfo) => {
      test.setTimeout(60_000);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const boundary = await installSelectedBoundary(page, baseURL);
      await page.goto(mapUrl, { waitUntil: "domcontentloaded" });
      await expect(page.locator('[data-spatial-instrument="active"]')).toBeVisible({ timeout: 30_000 });
      const sheet = page.locator("[data-spatial-bottom-sheet]");
      const list = sheet.locator("[data-temporal-venue-list]");
      await expect(list.locator("[data-spatial-venue-row]")).toHaveCount(2);
      expect(boundary.googleRequests).toEqual([]);
      expect(boundary.metadataRequests).toEqual([]);

      const origin = page.url();
      const fallbackPlace = places[0];
      const fallbackRow = list.locator(`[data-spatial-venue-row="${fallbackSlug}"]`);
      await fallbackRow.click();

      const card = sheet.locator(`[data-spatial-selected-venue="${fallbackSlug}"]`);
      await expect(card).toBeVisible();
      const commonsImage = card.locator('img[data-spatial-photo-source="curated"]');
      await assertRealImage(commonsImage, "curated");
      expect(await commonsImage.getAttribute("src")).toBe(boundary.commonsSrc);

      const credits = card.locator("[data-spatial-photo-credit]");
      await expect(credits.locator("[data-photo-credit-author]")).toHaveText(boundary.curated.author);
      const sourceLink = credits.getByRole("link", { name: "Wikimedia Commons", exact: true });
      const licenseLink = credits.getByRole("link", { name: boundary.curated.license, exact: true });
      await expect(sourceLink).toHaveAttribute("href", boundary.curated.source_url);
      await expect(licenseLink).toHaveAttribute("href", boundary.curated.licenseUrl!);

      const initialGeometry = await assertSelectedCard(card, fallbackSlug, fallbackPlace.name);
      await testInfo.attach("full-selected-card-geometry", { body: JSON.stringify(initialGeometry), contentType: "application/json" });

      // Verify compact viewport keeps actions reachable without overflow.
      await page.setViewportSize({ width: viewport.width, height: 480 });
      await expect.poll(() => page.evaluate(() => innerHeight)).toBe(480);
      const compactGeometry = await assertSelectedCard(card, fallbackSlug, fallbackPlace.name);
      await testInfo.attach("compact-selected-card-geometry", { body: JSON.stringify(compactGeometry), contentType: "application/json" });
      await testInfo.attach("reviewed-local-commons-bytes", { body: await page.screenshot(), contentType: "image/png" });

      await page.goBack();
      await expect(page).toHaveURL(origin);
      await expect(card).toHaveCount(0);
      await expect(list.locator("[data-spatial-venue-row]")).toHaveCount(2);

      // Select owned local photo venue: renders owned photo with zero Commons credit.
      const creek = places[1];
      const creekRow = list.locator(`[data-spatial-venue-row="${creekSlug}"]`);
      await creekRow.click();
      const creekCard = sheet.locator(`[data-spatial-selected-venue="${creekSlug}"]`);
      await expect(creekCard).toBeVisible();
      const ownedImage = creekCard.locator('img[data-spatial-photo-source="owned"]');
      await assertRealImage(ownedImage, "owned");
      expect(await ownedImage.getAttribute("src")).toBe(boundary.owned.src);
      await expect(creekCard.locator("[data-spatial-photo-credit]")).toHaveCount(0);
      const ownedGeometry = await assertSelectedCard(creekCard, creekSlug, creek.name);
      await testInfo.attach("owned-selected-card-geometry", { body: JSON.stringify(ownedGeometry), contentType: "application/json" });

      await creekCard.getByRole("button", { name: "Clear selected venue", exact: true }).click();
      await expect(creekCard).toHaveCount(0);
      await expect(sheet.locator("[data-spatial-active-query]")).toContainText("park");
      await expect(sheet.getByRole("link", { name: "Back to search results", exact: true })).toHaveAttribute("href", returnTo);
      expect(new URL(page.url()).searchParams.get("in")).toBe("frederick");
      expect(boundary.googleRequests).toEqual([]);
      expect(boundary.metadataRequests).toEqual([]);
    });
  });
}

for (const width of [320, 375, 390, 430]) {
  test(`selected photo frame fills the card width cleanly with zero paid requests at ${width}px`, async ({ page, baseURL }, testInfo) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const boundary = await installSelectedBoundary(page, baseURL);
    await page.goto(mapUrl, { waitUntil: "domcontentloaded" });
    await expect(page.locator('[data-spatial-instrument="active"]')).toBeVisible({ timeout: 30_000 });
    const sheet = page.locator("[data-spatial-bottom-sheet]");
    const list = sheet.locator("[data-temporal-venue-list]");
    await list.locator(`[data-spatial-venue-row="${fallbackSlug}"]`).click();

    const card = sheet.locator(`[data-spatial-selected-venue="${fallbackSlug}"]`);
    const localImage = card.locator('img[data-spatial-photo-source="curated"]');
    await assertRealImage(localImage, "curated");

    const layout = await card.evaluate((element) => {
      const frame = element.querySelector<HTMLElement>("[data-spatial-selected-photo]")!;
      const heading = element.querySelector<HTMLElement>("h3")!;
      const cardBox = element.getBoundingClientRect();
      const imageBox = frame.getBoundingClientRect();
      const headingBox = heading.getBoundingClientRect();
      return {
        width: imageBox.width,
        height: imageBox.height,
        cardWidth: cardBox.width,
        textBelow: headingBox.top >= imageBox.bottom,
      };
    });
    expect(layout.width).toBeGreaterThanOrEqual(layout.cardWidth * 0.85);
    expect(layout.height).toBeGreaterThanOrEqual(104);
    expect(layout.textBelow).toBe(true);
    await assertSelectedCard(card, fallbackSlug, places[0].name);
    expect(boundary.googleRequests).toEqual([]);
    expect(boundary.metadataRequests).toEqual([]);
    await testInfo.attach("selected-photo-frame-and-budget", {
      contentType: "application/json",
      body: JSON.stringify({
        width,
        layout,
        paidProviderRequestsForwarded: 0,
        localHttpWebKitCspOnly: boundary.localCspAdjustments,
      }),
    });
  });
}

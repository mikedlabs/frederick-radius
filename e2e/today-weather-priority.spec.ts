import { showHeaderTools, todayArea } from "./today-controls";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { APPEARANCE_KEY } from "../src/lib/appearance";
import {
  dismissReturnBridge,
  emptyReturnBridgeState,
  RETURN_BRIDGE_STORAGE_KEY,
} from "../src/lib/return-bridge";

/**
 * The regular suite checks whichever real weather state resolves. Browser
 * routing cannot control TodayCard's server-side NWS/AirNow reads.
 * For strict unavailable coverage, use playwright.weather-guarded.config.ts
 * after the normal promoted production build. That config starts its own
 * runtime with the existing Node egress guard; no weather markup is fabricated.
 */
const VIEWPORTS = [
  { width: 320, height: 844 },
  { width: 375, height: 844 },
  { width: 390, height: 844 },
  { width: 430, height: 844 },
  { width: 1280, height: 900 },
] as const;

test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL ?? "http://localhost:3010");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await context.addCookies([
    { name: "fr_onboarded", value: "1", domain: origin.hostname, path: "/" },
    { name: "fr_scope", value: "county", domain: origin.hostname, path: "/" },
  ]);
  await page.addInitScript(({ key, state }) => {
    localStorage.setItem("fr:scope:v1", "county");
    localStorage.setItem(key, JSON.stringify(state));
  }, {
    key: RETURN_BRIDGE_STORAGE_KEY,
    state: dismissReturnBridge(emptyReturnBridgeState()),
  });
  await page.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin.origin) return route.abort();
    // Record keyboard navigation to the real forecast destination without
    // entering Pulse's server/provider work. This proves the route request,
    // not the destination's weather data or complete navigation lifecycle.
    if (url.pathname === "/pulse" && url.searchParams.get("open") === "weather") {
      return route.abort();
    }
    if (url.pathname === "/api/auth/me") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: '{"user":null}',
      });
    }
    if (url.pathname.startsWith("/api/") || !["GET", "HEAD"].includes(request.method())) {
      return route.abort();
    }
    return route.continue();
  });
});

async function fivePointForecastProbe(forecast: Locator) {
  return forecast.evaluate((link) => {
    const rect = link.getBoundingClientRect();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    const points = [[x, y], [x - 21.5, y], [x + 21.5, y], [x, y - 21.5], [x, y + 21.5]];
    return points.map(([px, py]) => {
      const hit = document.elementFromPoint(px, py);
      return px >= 0 && py >= 0 && px < innerWidth && py < innerHeight &&
        (hit === link || (hit !== null && link.contains(hit)));
    });
  });
}

async function tabToWeatherControl(page: Page, forecast: Locator) {
  for (let presses = 0; presses < 40; presses += 1) {
    await page.keyboard.press("Tab");
    if (await forecast.evaluate((link) => document.activeElement === link)) return;
  }
  throw new Error("The weather control was not reachable within 40 ordinary Tab presses.");
}

for (const appearance of ["light", "dark"] as const) {
  test.describe("Today weather priority in explicit " + appearance + " appearance", () => {
    test.use({ colorScheme: appearance });
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(({ key, value }) => {
        localStorage.setItem(key, value);
      }, { key: APPEARANCE_KEY, value: appearance });
    });

    for (const viewport of VIEWPORTS) {
      test.describe(viewport.width + "x" + viewport.height, () => {
        test.use({
          viewport,
          isMobile: viewport.width < 640,
          hasTouch: viewport.width < 640,
        });

        test("the weather strip follows the cover and precedes local events and discovery", async ({ page }, testInfo) => {
          test.setTimeout(60_000);
          const providerMode = testInfo.config.metadata.weatherProviderMode ?? "actual";
          expect(["actual", "guarded-unavailable"]).toContain(providerMode);
          const runtimeErrors: string[] = [];
          page.on("pageerror", (error) => runtimeErrors.push(error.message));
          const response = await page.goto("/today?in=county", { waitUntil: "domcontentloaded" });
          expect(response?.status()).toBe(200);
          await expect(page.locator("html")).toHaveAttribute("data-appearance", appearance);
          await expect(page.locator("main h1")).toHaveCount(1);
          await expect(todayArea(page)).toBeEnabled();
          const weather = page.locator("[data-today-weather]");
          const renderedWeather = weather.locator("[data-weather-state]");
          const forecast = weather.locator('a[href*="open=weather"]');
          const header = page.locator("[data-today-header]");
          const find = header.locator('[data-surface-row="find"]');
          await expect(page.locator("[data-today-masthead] [data-today-area-trigger]")).toBeVisible();
          const places = page.locator('[data-today-current-content] > [aria-label="Places for your area"]');
          const events = page.locator("#whats-on");
          await expect(weather).toHaveCount(1);
          await expect(forecast).toHaveCount(1);
          await expect(page.locator('a[href*="/pulse"][href*="open=weather"]')).toHaveCount(1);
          await expect(forecast.locator("a, button, input, select, textarea")).toHaveCount(0);
          await expect(renderedWeather).toHaveCount(1);
          await expect(renderedWeather).toHaveAttribute("data-weather-state", /^(available|safety-only|unavailable)$/);
          await expect(renderedWeather).toBeVisible();
          const weatherState = await renderedWeather.getAttribute("data-weather-state");
          if (providerMode === "guarded-unavailable") {
            await test.step("guarded server resolves honest unavailable weather", async () => {
              expect(weatherState).toBe("unavailable");
              await expect(weather).toContainText("Forecast unavailable");
              await expect(weather.locator('[aria-label="Today in Frederick"]')).toHaveCount(0);
              // An ordinary guarded day has no interruption above the masthead.
              // Active alert priority remains separately guarded by TodayHierarchy.
              await expect(page.getByRole("region", { name: "Heads up", exact: true })).toHaveCount(0);
            });
          }
          await expect(find).toBeVisible();
          await expect(places).toBeAttached();
          await expect(events).toBeAttached();
          await page.evaluate(async () => {
            await document.fonts.ready;
            await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
          });

          const order = await weather.evaluate((element) => {
            const before = (selector: string) => {
              const next = document.querySelector(selector);
              return next !== null && Boolean(element.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING);
            };
            const heading = document.querySelector("main .scroll-masthead h1");
            return {
              afterHeading: heading !== null && Boolean(heading.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING),
              inMasthead: element.closest("[data-today-masthead]") !== null,
              beforeDiscovery: before("[data-today-local-discovery]"),
              beforePlaces: before('[data-today-current-content] > [aria-label="Places for your area"]'),
              beforeEvents: before("#whats-on"),
            };
          });
          expect(order).toEqual({ afterHeading: true, inMasthead: true, beforeDiscovery: true, beforePlaces: true, beforeEvents: true });

          const weatherBox = (await weather.boundingBox())!;
          const headingBox = (await page.locator("main .scroll-masthead h1").boundingBox())!;
          const headerBox = (await header.boundingBox())!;
          const coverBottom = await weather.evaluate((element) => element.previousElementSibling!.getBoundingClientRect().bottom);
          expect(await page.evaluate(() => window.scrollY)).toBe(0);
          expect(weatherBox.height).toBeGreaterThan(0);
          expect(headingBox.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height - 1);
          expect(headingBox.y + headingBox.height).toBeLessThanOrEqual(coverBottom + 1);
          expect(weatherBox.y).toBeGreaterThanOrEqual(coverBottom - 1);
          await expect(renderedWeather).toHaveAttribute("data-weather-density", "masthead");
          expect(weatherBox.y + weatherBox.height).toBeLessThanOrEqual(viewport.height);
          expect(weatherBox.x).toBeGreaterThanOrEqual(0);
          expect(weatherBox.x + weatherBox.width).toBeLessThanOrEqual(viewport.width);
          await expect.poll(() => page.evaluate(() =>
            document.documentElement.scrollWidth - window.innerWidth,
          )).toBeLessThanOrEqual(1);

          const details = renderedWeather.locator("details");
          const summary = details.locator("summary[data-today-weather-summary]");
          const entryControl = weatherState === "available" ? summary : forecast;
          if (weatherState === "available") {
            await expect(details).toHaveCount(1);
            await expect(details).not.toHaveAttribute("open");
            await expect(summary).toHaveAccessibleName(/Forecast details for Frederick.*Sunrise.*Sunset/);
            await expect(summary.locator("[data-daylight-scale] time")).toHaveCount(2);
            await expect(forecast).not.toBeVisible();
            await expect(summary.locator("a, button, input, select, textarea, div")).toHaveCount(0);
          }
          const entryBox = (await entryControl.boundingBox())!;
          // Keep the same physical44px oracle for the single collapsed owner.
          expect(Math.round(entryBox.height * 100) / 100).toBeGreaterThanOrEqual(44);
          expect(entryBox.width).toBeGreaterThanOrEqual(44);
          await expect.poll(() => fivePointForecastProbe(entryControl)).toEqual([true, true, true, true, true]);
          const dailyFacts = page.locator('[data-today-masthead] [data-weather-fact]:not([data-weather-fact="air-quality"])');
          const daylight = renderedWeather.locator("[data-daylight-scale]");
          await expect(daylight.locator("button, a, input")).toHaveCount(0);
          const solar = daylight.locator("[data-weather-fact]");
          await expect(solar).toHaveCount(2);
          await expect(solar.first()).toHaveText(/^Sunrise\s+\d{1,2}:\d{2}\s*AM/i);
          await expect(solar.last()).toHaveText(/^Sunset\s+\d{1,2}:\d{2}\s*PM/i);
          await expect(daylight.locator("time")).toHaveCount(2);
          for (const time of await daylight.locator("time").all()) {
            await expect(time).toBeVisible();
            expect(Number.isFinite(Date.parse((await time.getAttribute("datetime")) ?? ""))).toBe(true);
          }
          const factCount = await dailyFacts.count();
          if (weatherState === "available") {
            // TodayWeatherView intentionally omits today's High after sunset once
            // NWS stops publishing a daytime high, leaving Low, Sunrise, and Sunset.
            expect([3, 4]).toContain(factCount);
          }
          const readings = factCount === 3
            ? [
                /^Low\s+(?:[−-]?\d+°|–\s*unavailable)$/i,
                /^Sunrise\s+(?:\d{1,2}:\d{2}\s*[AP]M|–\s*unavailable)$/i,
                /^Sunset\s+(?:\d{1,2}:\d{2}\s*[AP]M|–\s*unavailable)$/i,
              ]
            : [
                /^(?:(?:Earlier high|High)\s+[−-]?\d+°|High\s+–\s*unavailable)$/i,
                /^Low\s+(?:[−-]?\d+°|–\s*unavailable)$/i,
                /^Sunrise\s+(?:\d{1,2}:\d{2}\s*[AP]M|–\s*unavailable)$/i,
                /^Sunset\s+(?:\d{1,2}:\d{2}\s*[AP]M|–\s*unavailable)$/i,
              ];
          for (const [index, fact] of (await dailyFacts.all()).entries()) {
            await expect(fact).toBeVisible();
            if (weatherState === "available") await expect(fact).toHaveText(readings[index]);
            else await expect(fact).not.toContainText(/unavailable|–/);
          }
          // A missing air-quality reading waits inside the closed details.
          for (const note of await renderedWeather.locator("[data-weather-routine-note]").all()) {
            await expect(note).not.toBeVisible();
            expect(await note.evaluate((element) => element.closest("details") !== null)).toBe(true);
          }
          // A missing alert feed and every warning stay in the first read.
          const visibleSafety = renderedWeather.locator("[data-weather-headline], [data-weather-safety-note]");
          for (const note of await visibleSafety.all()) {
            await expect(note).toBeVisible();
            expect(await note.evaluate((element) => element.closest("details") === null)).toBe(true);
          }
          expect(runtimeErrors).toEqual([]);
          await testInfo.attach("weather-priority-geometry", {
            contentType: "application/json",
            body: JSON.stringify({ viewport, appearance, providerMode, state: weatherState, order, weatherBox, entryBox,
              probe: "Center and four cardinal points at +/-21.5px; bounded samples, not exhaustive area proof." }),
          });
          const screenshotPath = testInfo.outputPath(`today-weather-${appearance}-${viewport.width}.png`);
          await page.screenshot({ path: screenshotPath, fullPage: true });
          await testInfo.attach("weather-priority-screenshot", { path: screenshotPath, contentType: "image/png" });
          const firstScreenPath = testInfo.outputPath(`today-first-screen-${appearance}-${viewport.width}.png`);
          await page.screenshot({ path: firstScreenPath, fullPage: false });
          await testInfo.attach("weather-priority-first-screen", { path: firstScreenPath, contentType: "image/png" });

          await tabToWeatherControl(page, entryControl);
          await expect(entryControl).toBeFocused();
          if (weatherState === "available") {
            await test.step("one native weather control reveals dated evidence and the full forecast route", async () => {
              await page.keyboard.press("Enter");
              await expect(details).toHaveAttribute("open", "");
              await expect(details.getByText("NWS forecast · Frederick", { exact: true })).toBeVisible();
              await expect(daylight).toBeVisible();
              const condition = details.locator("[data-weather-condition]");
              if (await condition.count()) await expect(condition).toBeVisible();
              const issued = details.locator("[data-weather-issuance] time");
              if (await issued.count()) {
                await expect(issued).toBeVisible();
                const originalIssuance = await issued.getAttribute("datetime");
                expect(Number.isFinite(Date.parse(originalIssuance ?? ""))).toBe(true);
                expect(await issued.innerText()).toMatch(/\b20\d{2}\b/);
              } else {
                await expect(details.getByText("Issue time unavailable", { exact: true })).toBeVisible();
              }
              await page.keyboard.press("Tab");
              await expect(forecast).toBeFocused();
              const forecastBox = (await forecast.boundingBox())!;
              expect(Math.round(forecastBox.height * 100) / 100).toBeGreaterThanOrEqual(44);
              expect(forecastBox.width).toBeGreaterThanOrEqual(44);
              await expect.poll(() => fivePointForecastProbe(forecast)).toEqual([true, true, true, true, true]);
              await page.keyboard.press("Shift+Tab");
              await expect(summary).toBeFocused();
              await page.keyboard.press("Enter");
              await expect(details).not.toHaveAttribute("open");
              await expect(forecast).not.toBeVisible();
              for (const note of await visibleSafety.all()) await expect(note).toBeVisible();
              await page.keyboard.press("Enter");
              await expect(details).toHaveAttribute("open", "");
              await page.keyboard.press("Tab");
              await expect(forecast).toBeFocused();
              await testInfo.attach("native-forecast-disclosure-keyboard", {
                contentType: "application/json",
                body: JSON.stringify({ exercised: true, appearance, viewport, providerMode, weatherState,
                  contract: "Tab → summary → Enter → dated evidence → Tab → Full forecast → Shift+Tab → summary → Enter close/reopen → Tab → Full forecast" }),
              });
            });
          } else {
            await expect(details).toHaveCount(0);
            await expect(forecast).toBeVisible();
            await testInfo.attach("native-forecast-disclosure-keyboard", {
              contentType: "application/json",
              body: JSON.stringify({ exercised: false, appearance, viewport, providerMode, weatherState,
                reason: "Unavailable/safety-only weather keeps its direct real forecast route without fabricating a routine read." }),
            });
          }
          const href = new URL((await forecast.getAttribute("href"))!, page.url());
          expect(href.pathname).toBe("/pulse");
          expect(href.searchParams.get("open")).toBe("weather");
          const [request] = await Promise.all([
            page.waitForRequest((candidate) => {
              const url = new URL(candidate.url());
              return url.pathname === "/pulse" && url.searchParams.get("open") === "weather";
            }),
            page.keyboard.press("Enter"),
          ]);
          expect(request.method()).toBe("GET");
        });
      });
    }
  });
}


test.describe("Today first-visit appearance", () => {
  test.use({ colorScheme: "dark", viewport: { width: 375, height: 844 } });

  test("starts in Obsidian dark by default and preserves an explicit light choice after reload", async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto("/today?in=county", { waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("data-appearance", "dark");
    await showHeaderTools(page);
    await expect(page.getByRole("button", { name: "Switch to light appearance", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Switch to light appearance", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-appearance", "light");
    await expect(page.getByRole("button", { name: "Switch to dark appearance", exact: true })).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), APPEARANCE_KEY)).toBe("light");
    await page.reload({ waitUntil: "domcontentloaded" });
    await showHeaderTools(page);
    await expect(page.locator("html")).toHaveAttribute("data-appearance", "light");
    await expect(page.getByRole("button", { name: "Switch to dark appearance", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Switch to dark appearance", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-appearance", "dark");
    expect(await page.evaluate((key) => localStorage.getItem(key), APPEARANCE_KEY)).toBe("dark");
  });
});

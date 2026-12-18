import { test, expect } from "@playwright/test";

test.use({ javaScriptEnabled: false, viewport: { width: 320, height: 700 } });

test("Core links and public event evidence survive without scripts", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.origin === new URL(baseURL!).origin && !/^\/api\/(?:place-photo|analytics)/.test(url.pathname)
      ? route.continue() : route.abort();
  });
  for (const scope of ["county", "brunswick"]) {
    await page.goto(scope === "county" ? "/today" : "/today?in=brunswick", { waitUntil: "domcontentloaded" });
    const primary = page.getByRole("group", { name: "Start here" });
    await expect(primary.getByRole("link")).toHaveCount(3);
    await expect(primary.getByRole("link", { name: "Plan a few hours" })).toHaveAttribute("href", new RegExp("in=" + scope));
    await expect(primary.getByRole("link", { name: "Walk downtown" })).toHaveAttribute("href", "/today/two-hours-downtown");
    await expect(primary.getByRole("link", { name: "Open now" })).toHaveAttribute("href", scope === "county" ? "/open-now" : "/open-now?in=brunswick");
    await expect(page.getByRole("link", { name: "Find a place, service, event, or answer" })).toBeVisible();
    const agenda = page.getByRole("region", { name: "Events today", exact: true });
    await expect(agenda).toBeVisible();
    await expect(agenda.getByText("All events", { exact: true })).toBeVisible();
    const count = agenda.locator("[data-today-pick-count]");
    if (await count.count()) {
      const size = Number(await count.getAttribute("data-today-pick-count"));
      expect(size).toBeGreaterThan(0);
      expect(size).toBeLessThanOrEqual(3);
      await expect(agenda.locator('ul > li a[href^="/events/"]').first()).toBeVisible();
      if (size > 1) {
        await agenda.locator("summary").first().click();
        await expect(agenda.locator("details[open] > ul > li")).toHaveCount(size - 1);
      }
    } else {
      await expect(agenda).toContainText(/no event picks|unavailable|Partial calendar/i);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);
  }
  await page.goto("/events", { waitUntil: "domcontentloaded" });
  const preview = page.locator("[data-events-restore-preview]");
  await expect(preview).toBeVisible();
  const cards = preview.locator("ol > li");
  const total = await cards.count();
  if (total > 0) {
    expect(total).toBeLessThanOrEqual(12);
    await expect(preview.locator("[data-events-preview-count]")).toContainText(String(total));
    await expect(preview.locator("a[data-events-preview-link]").first()).toBeVisible();
    await expect(preview.locator("[data-event-credit]").first()).toBeVisible();
    await expect(preview.locator("[data-events-browse-month]")).toBeVisible();
  } else {
    await expect(preview.getByText(/Preview listings are unavailable/)).toBeVisible();
    await expect(preview.getByRole("link", { name: "County calendar", exact: true })).toBeVisible();
    await expect(preview.getByRole("link", { name: "Celebrate Frederick calendar" })).toBeVisible();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);
});

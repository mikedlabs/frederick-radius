import { expect, test } from "@playwright/test";

test.use({
  viewport: { width: 320, height: 568 },
  isMobile: true,
  hasTouch: true,
});

test("Today keeps the first open-place pick in view when photos fall back", async ({
  page,
}) => {
  const transparentGif = Buffer.from(
    "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
    "base64",
  );

  await page.route("**/api/place-photo?*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "image/gif",
      body: transparentGif,
    });
  });
  await page.route("**/api/want?*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        hero: {
          slug: "first-local-pick",
          name: "First local pick",
          photo: "/api/place-photo?name=first",
          where: "Frederick",
          distance: null,
          fact: "Open now",
          confidence: "confirmed", hours_verified: true, hours_updated_at: new Date(Date.now() - 60_000).toISOString(), hours_source: "first_party",
        },
        also: [
          {
            slug: "second-local-pick",
            name: "Second local pick",
            photo: "/api/place-photo?name=second",
            where: "Frederick",
            distance: null,
            fact: "Open now",
            confidence: "confirmed", hours_verified: true, hours_updated_at: new Date(Date.now() - 60_000).toISOString(), hours_source: "first_party",
          },
        ],
        browseHref: "/open-now",
        contextLabel: "Across Frederick County",
        contextSource: "county",
        mayAssertNoneOpen: false,
      }),
    });
  });

  await page.goto("/today", { waitUntil: "domcontentloaded" });
  const actions = page.getByRole("group", { name: "Start here" });
  await expect(actions.getByRole("link", { name: "Plan a few hours" })).toBeVisible();
  const lead = page.locator('[data-shelf-lead="true"]').filter({ hasText: "First local pick" });
  await expect(lead.getByRole("heading", { name: "First local pick" })).toBeVisible();
  await expect(lead.locator("[data-today-pick-fact]")).toHaveText("Open now");
  await expect(lead.locator("[data-today-pick-fact]")).toBeVisible();
  await expect(lead.locator("time[data-freshness-chip]")).toBeVisible();
  await expect(lead.getByRole("link", { name: "View place: First local pick" }))
    .toHaveAttribute("href", /\/places\/first-local-pick/);

  const rail = page
    .getByRole("region", { name: "Places confirmed open right now" })
    .locator(".shelf-rail");
  await expect
    .poll(() => rail.evaluate((element) => element.scrollLeft))
    .toBe(0);
  expect(
    await rail.evaluate((element) => {
      const first = element.firstElementChild?.getBoundingClientRect();
      const frame = element.getBoundingClientRect();
      return Boolean(first && first.left >= frame.left - 1);
    }),
  ).toBe(true);
});

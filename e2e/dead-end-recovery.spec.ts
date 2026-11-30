import { expect, test } from "@playwright/test";

test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  geolocation: { longitude: -77.4106, latitude: 39.4143 },
  permissions: ["geolocation"],
});

test("sign-in cancel preserves the safe page the visitor meant to open", async ({ page }) => {
  await page.goto("/auth/login?next=%2Fsettings", { waitUntil: "domcontentloaded" });

  await expect(page.getByRole("link", { name: "Back to Settings" })).toHaveAttribute(
    "href",
    "/settings",
  );
});

test("a failed shared-list request is recoverable and is not called an empty list", async ({ page }) => {
  await page.route("**/api/places/by-slugs**", async (route) => {
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "temporarily-unavailable" }),
    });
  });

  await page.goto("/radius/shared?p=gravel-and-grind-frederick", {
    waitUntil: "domcontentloaded",
  });

  await expect(page.getByText("This shared list did not load.")).toBeVisible();
  await expect(page.getByText("This shared list is empty.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to Today" })).toHaveAttribute(
    "href",
    "/today",
  );
});

test("legacy wheel links converge on Today", async ({ page }) => {
  await page.goto("/wheel", { waitUntil: "domcontentloaded" });

  await expect(page).toHaveURL(/\/today$/);
});

test("legacy weekend links preserve the weekend event lens", async ({ page }) => {
  await page.goto("/weekend", { waitUntil: "domcontentloaded" });

  await expect(page).toHaveURL(/\/events\?.*lens=weekend/);
});

test("the contacts directory hands uncertain questions to Ask Radius", async ({ page }) => {
  await page.goto("/contacts", { waitUntil: "domcontentloaded" });

  await expect(page.getByRole("link", { name: "Not sure who to call?" })).toHaveAttribute(
    "href",
    "/ask",
  );
});

test("contacts keeps secondary sharing tools tucked away until requested", async ({ page }) => {
  await page.goto("/contacts", { waitUntil: "domcontentloaded" });

  await expect(page.getByRole("link", { name: "Text these" })).toBeHidden();
  await page.getByText("Save or share these numbers", { exact: true }).click();
  await expect(page.getByRole("link", { name: "Text these" })).toBeVisible();
});

test("a cold report deep link closes to the map instead of a blank browser page", async ({ page }) => {
  await page.goto("/report", { waitUntil: "domcontentloaded" });

  await page.getByRole("link", { name: "Close and go back" }).click();
  await expect(page).toHaveURL(/\/map$/);
});

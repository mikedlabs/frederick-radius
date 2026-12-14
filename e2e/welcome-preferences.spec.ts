import { test, expect } from "@playwright/test";

test.use({ viewport: { width: 320, height: 650 }, hasTouch: true });

for (const skip of [false, true]) {
  test(`Welcome ${skip ? "skips without changing preferences" : "adds the chosen interest"} and leaves Saved alone`, async ({ page, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || route.request().method() !== "GET") return route.abort();
      if (url.pathname === "/today" && route.request().resourceType() === "document") return route.fulfill({ contentType: "text/html", body: "<main>Today</main>" });
      return route.continue();
    });
    await page.addInitScript(() => {
      if (location.pathname !== "/welcome") return;
      localStorage.setItem("fr:interests:v1", '["arts"]');
      localStorage.setItem("fr:saved:v1", "[]");
    });
    await page.goto("/welcome", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: /Outdoors/ }).tap();
    await page.getByRole("button", { name: "Back" }).tap();
    await page.getByRole("button", { name: /With kids/ }).tap();
    await expect(page.getByRole("heading", { name: /Do you live/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    if (skip) await page.getByRole("link", { name: "Skip setup" }).tap();
    else await page.getByRole("button", { name: /Just visiting/ }).tap();
    await expect(page).toHaveURL(/\/today$/);
    const [saved, interests, mode] = await page.evaluate(() =>
      ["fr:saved:v1", "fr:interests:v1", "fr:mode:v1"].map(key => localStorage.getItem(key)));
    expect(saved).toBe("[]");
    expect(JSON.parse(interests!)).toEqual(skip ? ["arts"] : ["arts", "family"]);
    expect(mode).toBe(skip ? null : "visitor");
  });
}

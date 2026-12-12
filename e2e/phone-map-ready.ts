import { expect, type Page } from "@playwright/test";

const MAP_DOCK_SELECTOR = "[data-spatial-instrument=active] [data-spatial-bottom-sheet]";
export const MAP_INTERACTIVE_BUDGET_MS = 15_000;

export async function expectPhoneMapReady(page: Page, navigationStartedAt: number) {
  // /map mounts its interactive dock from a client-only chunk. A fixed pause
  // races that chunk on slower CI runners, while an unbounded readiness wait
  // could hide a genuinely broken map. Count navigation time toward one clear
  // mobile-interactivity budget and fail if the dock cannot meet it.
  const remaining = () => Math.max(1, MAP_INTERACTIVE_BUDGET_MS - (Date.now() - navigationStartedAt));
  const sheet = page.locator(MAP_DOCK_SELECTOR);
  await expect(
    sheet,
    `/map should expose its interactive dock within ${MAP_INTERACTIVE_BUDGET_MS}ms`,
  ).toBeVisible({ timeout: remaining() });

  // A peek alone does not establish readiness. With no WebGL the sheet
  // must expand on its own and expose an actionable place within budget.
  const loaded = page.locator('[data-sovereign-webgl-map="active"][data-map-loaded="true"] canvas');
  const unavailable = page.locator('[data-sovereign-webgl-map="unavailable"]');
  await expect(loaded.or(unavailable)).toBeVisible({ timeout: remaining() });
  if (await unavailable.isVisible()) {
    await expect(sheet.getByRole("button", { name: "Full", exact: true }))
      .toHaveAttribute("aria-pressed", "true", { timeout: remaining() });
    const row = sheet.locator("button[data-spatial-venue-row]").first();
    await expect(row).toBeVisible({ timeout: remaining() });
    await expect(row).toBeEnabled({ timeout: remaining() });
    await expect(row).toHaveAttribute("data-spatial-venue-row", /\S/, { timeout: remaining() });
    await expect(row).toHaveAccessibleName(/\S/, { timeout: remaining() });
  }

  expect(
    Date.now() - navigationStartedAt,
    `/map exceeded its ${MAP_INTERACTIVE_BUDGET_MS}ms interaction-readiness budget`,
  ).toBeLessThanOrEqual(MAP_INTERACTIVE_BUDGET_MS);
}

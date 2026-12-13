import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import TodayScopeStatus, { todayScopeStatusText } from "./TodayScopeStatus";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));

describe("TodayScopeStatus", () => {
  it("prints the initial saved area in the cover before the client reads storage", () => {
    const html = renderToStaticMarkup(createElement(TodayScopeStatus, { density: "hero", initialScope: "town:brunswick" }));
    expect(html).toContain("<h1><span>Brunswick</span>");
  });
  it("names the part of Today that follows a selected town", () => {
    expect(todayScopeStatusText("town:brunswick")).toBe(
      "Brunswick picks · Weather for the whole county",
    );
  });

  it("keeps nearby and countywide scope claims honest", () => {
    expect(todayScopeStatusText("nearme")).toBe(
      "Near me picks · Weather and events for the whole county",
    );
    expect(todayScopeStatusText("nearme", false)).toBe(
      "Near me needs your location · Weather and events for the whole county",
    );
    expect(todayScopeStatusText("county")).toBe("Whole county briefing");
    expect(todayScopeStatusText(null)).toBe("Whole county briefing");
  });

  it("compacts redundant county text without removing the picker or explicit location opt-in", () => {
    const html = renderToStaticMarkup(createElement(TodayScopeStatus, { density: "compact" }));
    expect(html).toContain('data-today-scope-density="compact"');
    expect(html).toMatch(/<p[^>]*role="status"[^>]*class="sr-only"/);
    expect(html).toContain("Whole county briefing");
    expect(html).toContain("Choose your area");
    expect(html).toContain("Whole county");
    expect(html).toContain("Use my location");
    expect(html).not.toContain("data-today-dateline");
  });

  it("makes the hero heading a single area disclosure with an explicit location opt-in", () => {
    const html = renderToStaticMarkup(createElement(TodayScopeStatus, { density: "hero" }));
    expect(html).toMatch(/<summary[^>]+data-today-area-trigger[^>]*><h1><span>Frederick County<\/span>/);
    expect(html.match(/<select/g)).toHaveLength(1);
    expect(html).toContain("Whole county briefing");
    expect(html).toContain("Use my location");
  });

  it("renders an accessible live status and an explicit location opt-in", () => {
    const html = renderToStaticMarkup(createElement(TodayScopeStatus));

    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('data-testid="today-scope-status"');
    expect(html).toContain("Whole county briefing");
    expect(html).toContain('type="button"');
    expect(html).toContain("Use my location");
  });
});

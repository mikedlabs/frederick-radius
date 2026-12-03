import { describe, expect, it } from "vitest";
import { canonicalRoutePathname } from "./canonical-pathname";

describe("canonicalRoutePathname", () => {
  it("normalizes internal county ISR twins back to their public routes", () => {
    expect(canonicalRoutePathname("/today/county")).toBe("/today");
    expect(canonicalRoutePathname("/open-now/county")).toBe("/open-now");
  });

  it("leaves all other routes untouched and defaults empty values to root", () => {
    expect(canonicalRoutePathname("/today")).toBe("/today");
    expect(canonicalRoutePathname("/today/weekend")).toBe("/today/weekend");
    expect(canonicalRoutePathname("/open-now")).toBe("/open-now");
    expect(canonicalRoutePathname("/events")).toBe("/events");
    expect(canonicalRoutePathname(null)).toBe("/");
    expect(canonicalRoutePathname(undefined)).toBe("/");
  });
});

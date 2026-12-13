// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import DaylightScale from "./DaylightScale";
import { sunTimes } from "@/lib/sun";
import { FREDERICK_CENTER } from "@/lib/geo";

function scaleFor(time: number) {
  const markup = renderToStaticMarkup(createElement(DaylightScale, { initialNow: time }));
  return new DOMParser().parseFromString(markup, "text/html");
}

const { sunrise, sunset } = sunTimes(new Date("2026-11-24T17:00:00Z"), FREDERICK_CENTER.lat, FREDERICK_CENTER.lng);
const start = sunrise!.getTime();
const end = sunset!.getTime();

describe("Today’s daylight readings", () => {
  it.each([start - 60_000, (start + end) / 2, end, Date.parse("2026-11-25T02:10:00Z")])(
    "shows both read-only solar times for the local date at %d, even after UTC midnight",
    (time) => {
      const page = scaleFor(time);
      const pair = page.querySelector("[data-daylight-scale]")!;
      expect(pair.textContent).toMatch(/Sunrise 7:\d\d AM.*Sunset 4:\d\d PM/);
      expect([...pair.querySelectorAll("time")].map(time => time.dateTime)).toEqual([sunrise!.toISOString(), sunset!.toISOString()]);
      expect(pair.querySelectorAll("[data-weather-fact]")).toHaveLength(2);
      expect(pair.querySelectorAll("button, input, a")).toHaveLength(0);
    },
  );

  it("omits unavailable endpoints instead of filling in an unrelated date", () => {
    const markup = renderToStaticMarkup(createElement(DaylightScale, { sunriseTime: "7:10 AM" }));
    expect(markup).toContain("7:10 AM");
    expect(markup).not.toMatch(/Sunset|dateTime/);
    expect(renderToStaticMarkup(createElement(DaylightScale, {}))).toBe("");
  });
});

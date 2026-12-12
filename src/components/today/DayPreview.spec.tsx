// @vitest-environment jsdom
import { existsSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { easternDayKey } from "@/lib/tz";
import { parseLayersParam } from "@/lib/overlays";
import DayPreview, { previewWindow } from "./DayPreview";
import { DayControls, daylightMoment } from "./DayScenes";
import DaylightScale from "./DaylightScale";
import LocalMapGuide from "./LocalMapGuide";

describe("Frederick day preview", () => {
  it.each([
    ["2026-03-08", 23], ["2026-11-01", 25], ["2026-12-12", 24], ["2026-12-31", 24],
  ])("bounds the complete Eastern calendar day on %s", (key, hours) => {
    const { start, length } = previewWindow(new Date(key + "T18:00:00Z"));
    expect(length).toBe(60 * hours);
    expect(easternDayKey(new Date(start - 1))).not.toBe(key);
    expect(easternDayKey(new Date(start))).toBe(key);
    expect(easternDayKey(new Date(start + length * 60000 - 1))).toBe(key);
    expect(easternDayKey(new Date(start + length * 60000))).not.toBe(key);
  });

  it("has one clock and two real sun targets even with a weather card", () => {
    const at = Date.parse("2026-12-13T02:00:00Z");
    const root = document.createElement("div");
    root.innerHTML = renderToStaticMarkup(<DayPreview initial={at}>
      <DaylightScale initialNow={at} /><DayControls />
    </DayPreview>);
    expect(root.querySelectorAll("[data-daylight-scale]")).toHaveLength(1);
    expect(root.querySelectorAll("button:disabled, input:disabled")).toHaveLength(4);
    expect(root.querySelector("input")?.value).toBe("1260");
    expect(root.querySelectorAll("[data-daylight-scale] button")).toHaveLength(2);
    for (const time of root.querySelectorAll("[data-daylight-scale] time")) {
      expect(easternDayKey(new Date(time.getAttribute("datetime")!))).toBe("2026-12-12");
    }
  });

  it("uses local seasonal artwork and the actual twilight boundary", () => {
    for (const month of ["01", "04", "07", "10"]) {
      const seen = new Set<string>();
      for (let i = 0; i < 1440; i += 10) {
        const moment = daylightMoment(new Date(Date.parse(`2026-${month}-15T05:00:00Z`) + i * 60_000));
        seen.add(moment.src);
      }
      expect(seen.size).toBe(5);
      for (const src of seen) expect(existsSync("public" + src), src).toBe(true);
    }
    const { sunset } = daylightMoment(new Date("2026-12-12T17:00:00Z"));
    expect(daylightMoment(new Date(sunset!.getTime() - 1)).phase).toBe("Golden hour");
    expect(daylightMoment(sunset!).phase).toBe("Twilight");
  });

  it("hands the mapper a single supported official layer without contacting a GIS provider", () => {
    const root = document.createElement("div");
    root.innerHTML = renderToStaticMarkup(<LocalMapGuide />);
    const links = [...root.querySelectorAll("a")];
    expect(links.map(link => link.pathname)).toEqual(Array(6).fill("/map"));
    for (const link of links) {
      const params = new URLSearchParams(link.search);
      expect(params.get("mode")).toBe("guide");
      expect(params.get("from")).toBe("today");
    }
    expect(links.flatMap(link => parseLayersParam(new URLSearchParams(link.search).get("layers"))))
      .toEqual(["planning", "cultural-assets", "rustic-roads", "bikeways", "mobility", "park-and-ride"]);
  });
});

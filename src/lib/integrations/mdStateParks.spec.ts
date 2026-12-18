import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import StateParkReference from "@/components/place/StateParkReference";
import raw from "@/data/md-state-parks.geojson.json";
import { stateParkReference } from "./mdStateParks";

const falls = { slug: "cunningham-falls-state-park-thurmont", name: "Cunningham Falls State Park" };
const gambrill = { slug: "gambrill-state-park-middletown", name: "Gambrill State Park" };
const captured = new Date("2026-12-18T16:05:14Z");
const now = new Date("2026-12-19T16:05:14Z");

describe("reviewed Maryland DNR park footprints", () => {
  it.each([
    { place: falls, polygons: 14, rings: 15, site: "cunningham", width: 0.06453, height: 0.08946, lat: 39.5905 },
    { place: gambrill, polygons: 2, rings: 3, site: "gambrill", width: 0.02308, height: 0.04334, lat: 39.47535 },
  ])("keeps every component, hole and local aspect ratio for $site", ({ place, polygons, rings, site, width, height, lat }) => {
    const result = stateParkReference(place, now)!;
    expect(result.manager).toBe("Maryland Park Service");
    expect(result.parkUrl).toBe("https://dnr.maryland.gov/publiclands/pages/western/" + site + ".aspx");
    expect(result.paths).toHaveLength(polygons);
    const d = result.paths.join("");
    expect(d.match(/M/g)).toHaveLength(rings);
    expect(d.match(/Z/g)).toHaveLength(rings);
    const points = Array.from(d.matchAll(/([0-9.]+),([0-9.]+)/g));
    const xs = points.map(p => Number(p[1])), ys = points.map(p => Number(p[2]));
    expect(Math.min(...ys)).toBe(8);
    expect(Math.max(...ys)).toBe(192);
    expect((Math.max(...xs) - Math.min(...xs)) / 184).toBeCloseTo(width * Math.cos(lat * Math.PI / 180) / height, 3);
  });

  it("binds exact slug and name, including the park-specific URL, with no nearby substitutions", () => {
    expect(stateParkReference({ ...falls, name: gambrill.name }, now)).toBeNull();
    expect(stateParkReference({ ...falls, slug: "cunningham-falls" }, now)).toBeNull();
    const modified = structuredClone(raw);
    modified.features.find(f => f.properties.OBJECTID === 486)!.properties.WebLink =
      "http://dnr.maryland.gov/publiclands/pages/western/cunningham.aspx";
    expect(stateParkReference(gambrill, now, modified)).toBeNull();
  });

  it("hides a future, invalid or overdue reference and preserves the exact observation", () => {
    const until = captured.getTime() + 365 * 86_400_000;
    expect(stateParkReference(falls, new Date(until))?.observedAt).toBe(raw.metadata.observedAt);
    for (const clock of [captured.getTime() - 1, NaN, until + 1]) {
      expect(stateParkReference(falls, new Date(clock))).toBeNull();
    }
    const redated = structuredClone(raw);
    redated.metadata.observedAt = now.toISOString();
    expect(stateParkReference(falls, now, redated)).toBeNull();
  });

  it("rejects partial, replaced, duplicate or malformed geometry and altered attribution", () => {
    const cases: Array<(input: typeof raw) => void> = [
      d => d.features.pop(),
      d => d.features.push(d.features[0]),
      d => { d.features[0] = d.features[1]; },
      d => { d.features[0].properties.OBJECTID = 155; d.features[0].properties.LandIntere = "ROW-"; },
      d => { d.features[0].properties.ManagedBy = "Other agency"; },
      d => { d.features[0].properties.DNRName = "GAMBRILL SP"; },
      d => { d.features[0].properties.LandIntere = "ROW-"; },
      d => { d.features[0].properties.County = "Washington"; },
      d => { d.features[0].properties.DESIG = "Other"; },
      d => { d.features[0].properties.DNRType = "Easement"; },
      d => { d.features[0].geometry.coordinates.pop(); },
      d => { d.features[0].geometry = d.features[1].geometry; },
      d => { d.metadata.source = "https://example.com"; },
      d => { d.metadata.credit = ""; },
      d => { d.metadata.metadataUrl = "https://example.com"; },
    ];
    for (const modify of cases) {
      const changed = structuredClone(raw);
      modify(changed);
      expect(stateParkReference(falls, now, changed)).toBeNull();
    }
    expect(stateParkReference(falls, now, null)).toBeNull();
  });

  it("renders a collapsed, server-readable reference with original metadata, credit and date", () => {
    const html = renderToStaticMarkup(createElement(StateParkReference, { place: gambrill, asOf: now }));
    expect(html).toContain("<details");
    expect(html).not.toMatch(/<details[^>]*\bopen\b/);
    expect(html).toContain("<summary");
    expect(html).toContain("North is up");
    expect(html).toContain('fill-rule="evenodd"');
    expect(html).toContain("Maryland Park Service");
    expect(html).toContain("General reference only");
    expect(html).toContain("cannot confirm public access, parcel lines or survey boundaries");
    expect(html).toContain("data-source-chip");
    expect(html).toContain(raw.metadata.credit);
    expect(html).toContain("data-freshness-chip");
    expect(html).toContain("Feed checked Dec 18, 2026");
    expect(html).toContain('href="/data/md-imap/dnr-lands-metadata.xml"');
    expect(html).not.toMatch(/<script|<iframe|open now|directions|entrance/i);
    expect(renderToStaticMarkup(createElement(StateParkReference, { place: { slug: "elsewhere", name: "Elsewhere" }, asOf: now }))).toBe("");
    expect(renderToStaticMarkup(createElement(StateParkReference, { place: gambrill, asOf: new Date("2028-01-01T12:00:00Z") }))).toBe("");
  });
});

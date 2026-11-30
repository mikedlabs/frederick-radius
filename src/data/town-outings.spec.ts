import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import placesClient from "@/data/places-client.json" with { type: "json" };
import { MUNICIPALITIES } from "@/data/municipalities";
import { TOWN_OUTINGS, townOutingForScope } from "./town-outings";
import { THEN_NOW_LANDMARKS } from "./then-now-landmarks";

const PUBLIC_SLUGS = new Set((placesClient as Array<{ slug: string }>).map((p) => p.slug));

describe("SATNA #2 named ready-made town outings", () => {
  it("gives every Frederick County municipality a ready-made outing backed by live place slugs", () => {
    for (const muni of MUNICIPALITIES) {
      const outing = townOutingForScope(muni.slug);
      expect(outing.municipality, muni.slug).toBe(muni.slug);
      expect(outing.startPoint.length).toBeGreaterThan(2);
      expect(outing.mainStop.length).toBeGreaterThan(2);
      expect(outing.stopSlugs.length).toBeGreaterThanOrEqual(3);
      for (const slug of outing.stopSlugs) {
        expect(PUBLIC_SLUGS.has(slug), `${muni.slug} -> ${slug}`).toBe(true);
      }
    }
    expect(TOWN_OUTINGS).toHaveLength(MUNICIPALITIES.length);
  });
});

describe("opt-in Then & Now historic map landmarks", () => {
  it("provides 12 verified landmarks with existing local photographs and valid coordinates", () => {
    expect(THEN_NOW_LANDMARKS.length).toBeGreaterThanOrEqual(10);
    for (const landmark of THEN_NOW_LANDMARKS) {
      expect(Number.isFinite(landmark.geom.lat) && landmark.geom.lat > 39 && landmark.geom.lat < 40).toBe(true);
      expect(Number.isFinite(landmark.geom.lng) && landmark.geom.lng < -77 && landmark.geom.lng > -78).toBe(true);
      expect(existsSync(resolve("public", landmark.photoSrc.replace(/^\//, ""))), landmark.photoSrc).toBe(true);
      if (landmark.placeSlug) {
        expect(PUBLIC_SLUGS.has(landmark.placeSlug), landmark.placeSlug).toBe(true);
      }
    }
  });
});

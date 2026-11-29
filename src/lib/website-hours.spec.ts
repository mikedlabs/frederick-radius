import { describe, expect, it } from "vitest";
import { validateWebsiteHoursArtifact, websiteHoursExpiry, websiteHoursForPlace, type WebsiteHoursArtifact } from "./website-hours";

const OBSERVED = "2026-11-29T18:00:00.000Z";
const EXPIRES = websiteHoursExpiry(OBSERVED);

function sampleArtifact(): WebsiteHoursArtifact {
  return {
    schema_version: 1,
    generated_at: OBSERVED,
    places: [
      {
        slug: "sample-bakery-frederick",
        source_url: "https://samplebakery.example.com/",
        source_name: "Sample Bakery",
        source_sha256: "a".repeat(64),
        observed_at: OBSERVED,
        expires_at: EXPIRES,
        coverage_from: "2026-11-29",
        coverage_through: "2026-12-06",
        identity_proof: {
          hostname: "samplebakery.example.com",
          matched_fields: ["phone", "street"],
        },
        hours: {
          mon: [{ open: "07:00", close: "15:00" }],
          tue: [{ open: "07:00", close: "15:00" }],
          wed: [{ open: "07:00", close: "15:00" }],
          thu: [{ open: "07:00", close: "15:00" }],
          fri: [{ open: "07:00", close: "16:00" }],
          sat: [{ open: "08:00", close: "16:00" }],
          sun: [],
        },
      },
    ],
  };
}

describe("website-hours", () => {
  it("validates a well-formed artifact and resolves fresh first-party hours", () => {
    const artifact = sampleArtifact();
    expect(() => validateWebsiteHoursArtifact(artifact)).not.toThrow();

    const result = websiteHoursForPlace(
      { slug: "sample-bakery-frederick" },
      artifact,
      new Date("2026-11-30T12:00:00.000Z"),
    );
    expect(result.enrolled).toBe(true);
    if (result.enrolled) {
      expect(result.observedAt).toBe(OBSERVED);
      expect(result.hours?.mon).toEqual([{ open: "07:00", close: "15:00" }]);
      expect(result.hours?._official?.source_url).toBe("https://samplebakery.example.com/");
      expect(result.hours?._official?.expires_at).toBe(EXPIRES);
    }
  });

  it("fails closed once the 7-day expiry passes", () => {
    const artifact = sampleArtifact();
    const expired = websiteHoursForPlace(
      { slug: "sample-bakery-frederick" },
      artifact,
      new Date("2026-12-07T00:00:00.000Z"),
    );
    expect(expired.enrolled).toBe(false);
  });

  it("rejects tampered expiry windows", () => {
    const artifact = sampleArtifact();
    artifact.places[0].expires_at = "2027-01-01T00:00:00.000Z";
    expect(() => validateWebsiteHoursArtifact(artifact)).toThrow();
    expect(websiteHoursForPlace({ slug: "sample-bakery-frederick" }, artifact, new Date(OBSERVED)).enrolled).toBe(false);
  });
});

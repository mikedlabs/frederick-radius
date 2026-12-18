import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { MERCHANT_HOURS_SOURCES, type MerchantHoursArtifact } from "@/lib/merchant-hours";
import { parseMerchantOfficialHours } from "../../../scripts/lib/merchant-official-hours";
import type { SourceEvidence } from "./source-ledger";
import BUSINESS_INFO_RAW from "@/data/business-info.json" with { type: "json" };
import MERCHANT_HOURS_RAW from "@/data/places-merchant-hours.json" with { type: "json" };
import {
  businessInfoRowEvidenceTimestamp,
  buildSourceArtifactEvidence,
  bundledSourceArtifactEvidence,
  merchantSourceArtifactEvidence,
} from "./source-artifact-evidence";

const fixtureNow = new Date("2026-10-19T23:30:00.000Z");
function merchantFixture(): MerchantHoursArtifact {
  const names = ["brewers-alley", "gravel-and-grind", "beans-in-the-belfry", "dublin-roasters"];
  return { schema_version: 1, review: [], // Explicit legacy fixture cohort; added sources must not borrow its evidence.
  places: MERCHANT_HOURS_SOURCES.filter((source) => ["brewers-alley-frederick", "gravel-and-grind-frederick", "beans-in-the-belfry-brunswick", "dublin-roasters-frederick"].includes(source.slug)).map((source, i) => parseMerchantOfficialHours(source, { url: source.url, observedAt: "2026-10-19T23:24:49.283Z", html: readFileSync(`tests/fixtures/merchant-hours/${names[i]}.html`, "utf8") }, fixtureNow)) };
}
function expectHonestArtifactOutcomes(evidence: SourceEvidence[]) {
  for (const item of evidence) {
    expect(item.kind).toBe("artifact");
    expect(Number.isFinite(Date.parse(item.attemptedAt))).toBe(true);
    if (item.outcome === "success") {
      expect(Number.isFinite(Date.parse(item.publishedAt!))).toBe(true);
      expect(Number.isFinite(Date.parse(item.succeededAt!))).toBe(true);
      expect(typeof item.recordCount).toBe("number");
      expect(item.recordCount).toBeGreaterThanOrEqual(0);
    } else {
      expect(item.outcome).toBe("failure");
      expect(item.error).toBeTruthy();
      expect(item.publishedAt).toBeUndefined();
      expect(item.succeededAt).toBeUndefined();
      expect(item.recordCount).toBeUndefined();
    }
  }
}

describe("bundled source artifact evidence", () => {
  it("uses commerce verification only when editorial evidence is absent", () => {
    expect(
      businessInfoRowEvidenceTimestamp({
        source: { fetchedAt: "2026-07-20T00:00:00.000Z" },
        commerce_source: { checkedAt: "2026-07-28T00:00:00.000Z" },
      }),
    ).toBe("2026-07-20T00:00:00.000Z");
    expect(
      businessInfoRowEvidenceTimestamp({
        commerce_source: { checkedAt: "2026-07-28T00:00:00.000Z" },
      }),
    ).toBe("2026-07-28T00:00:00.000Z");
    expect(businessInfoRowEvidenceTimestamp({})).toBeUndefined();
  });

  it("uses the oldest row timestamp so one fresh row cannot launder a stale batch", () => {
    expect(
      buildSourceArtifactEvidence([
        {
          sourceKey: "venue_event_extraction",
          timestamps: [
            "2026-07-26T12:00:00.000Z",
            "2026-07-28T09:00:00.000Z",
          ],
          recordCount: 2,
        },
      ]),
    ).toEqual([
      {
        sourceKey: "venue_event_extraction",
        kind: "artifact",
        attemptedAt: "2026-07-26T12:00:00.000Z",
        outcome: "success",
        succeededAt: "2026-07-26T12:00:00.000Z",
        publishedAt: "2026-07-26T12:00:00.000Z",
        recordCount: 2,
      },
    ]);
  });

  it("emits no evidence when any published row lacks a valid timestamp", () => {
    expect(
      buildSourceArtifactEvidence([
        {
          sourceKey: "municipal_civic_extraction",
          timestamps: [null, "", "unknown"],
          recordCount: 3,
        },
      ]),
    ).toEqual([]);
  });

  it("emits no evidence when row timestamp coverage is incomplete", () => {
    expect(
      buildSourceArtifactEvidence([
        {
          sourceKey: "business_info_extraction",
          timestamps: ["2026-07-22T00:00:00.000Z"],
          recordCount: 2,
        },
      ]),
    ).toEqual([]);
  });

  it("allows one timestamp to cover an atomic artifact", () => {
    expect(
      buildSourceArtifactEvidence([
        {
          sourceKey: "transit_gtfs",
          timestamps: ["2026-07-22"],
          recordCount: 17,
          timestampCoverage: "artifact",
        },
      ])[0],
    ).toMatchObject({
      publishedAt: "2026-07-22T00:00:00.000Z",
      recordCount: 17,
    });
  });

  it("dates a first-time commerce record so it cannot fail the evidence gate", async () => {
    // The gate below requires EVERY published row to be datable, so one fresh
    // row cannot make a stale batch look current. A place seen for the first
    // time whose extraction failed but whose home page yielded links used to
    // be written with commerce_links and no timestamp of any kind, which took
    // the whole business-info artifact out of evidence. Five such rows blocked
    // bot/business-info-refresh from 2026-08-04.
    const { mergeBusinessInfoCommerceEvidence } = await import(
      "../../../scripts/lib/business-info-refresh"
    );
    const link = {
      type: "menu",
      url: "https://example.com/menu",
      anchor_text: "Menu",
      source_url: "https://example.com/",
    };

    const firstTime = mergeBusinessInfoCommerceEvidence(undefined, {
      name: "Up on Market",
      commerceLinks: [link] as never,
      observed: { url: "https://example.com/", checkedAt: "2026-08-19T18:00:00.000Z" },
    });
    expect(firstTime.commerce_links).toHaveLength(1);
    expect(firstTime.commerce_source?.checkedAt).toBe("2026-08-19T18:00:00.000Z");

    // A dedicated commerce crawl's own timestamp always wins.
    const alreadyCrawled = mergeBusinessInfoCommerceEvidence(
      { name: "x", commerce_source: { url: "https://a", checkedAt: "2026-07-01T00:00:00.000Z" } },
      {
        name: "x",
        commerceLinks: [link] as never,
        observed: { url: "https://b", checkedAt: "2026-08-19T18:00:00.000Z" },
      },
    );
    expect(alreadyCrawled.commerce_source?.checkedAt).toBe("2026-07-01T00:00:00.000Z");

    // So does an existing extraction stamp; nothing incidental is added.
    const alreadyExtracted = mergeBusinessInfoCommerceEvidence(
      { name: "x", source: { url: "https://a", fetchedAt: "2026-07-01T00:00:00.000Z" } },
      {
        name: "x",
        commerceLinks: [link] as never,
        observed: { url: "https://b", checkedAt: "2026-08-19T18:00:00.000Z" },
      },
    );
    expect(alreadyExtracted.commerce_source).toBeUndefined();
  });

  it("recognizes every workflow artifact currently bundled for monitoring", () => {
    const evidence = bundledSourceArtifactEvidence();
    expect(evidence.find(item => item.sourceKey === "md_dnr_owned_state_parks")).toMatchObject({
      recordCount: 5, publishedAt: "2026-12-18T16:05:14.000Z",
    });
    const merchantArtifact = MERCHANT_HOURS_RAW as MerchantHoursArtifact;
    // Registration and publication are separate: an enrolled source can still
    // be held. Expect only owners with actual retained approval/review rows,
    // without maintaining a second list that blocks the next reviewed batch.
    const merchantKeys = [
      ...merchantArtifact.places.map((row) => row.slug),
      ...merchantArtifact.review.map((row) => row.slug),
    ].map((slug) => {
      const owner = MERCHANT_HOURS_SOURCES.find((source) => source.slug === slug);
      expect(owner, `Registered owner for retained merchant ${slug}`).toBeDefined();
      return owner!.ledger_id;
    });

    expect([...new Set(evidence.map((item) => item.sourceKey))].sort()).toEqual([...new Set([
      ...merchantKeys,
      "md_dnr_owned_state_parks",
      "business_info_extraction",
      "fcpl_branch_hours",
      "municipal_civic_extraction",
      "transit_gtfs",
      "venue_event_extraction",
    ])].sort());
    expect(
      evidence.find((item) => item.sourceKey === "business_info_extraction"),
    ).toMatchObject({
      kind: "artifact",
      recordCount: Object.keys(BUSINESS_INFO_RAW).length,
    });
    expectHonestArtifactOutcomes(evidence);
  });
});


describe("merchant source publication evidence", () => {
  it("counts both accepted Common Market store bindings under one canonical source owner", () => {
    const artifact = MERCHANT_HOURS_RAW as MerchantHoursArtifact;
    const slugs = ["common-market-frederick", "common-market"];
    const rows = slugs.map((slug) => {
      const row = artifact.places.find((item) => item.slug === slug);
      expect(row).toBeDefined();
      return row!;
    });

    const expected = rows.map((row) => ({ sourceKey: "common_market_hours", kind: "artifact", attemptedAt: row.observed_at,
      outcome: "success", succeededAt: row.observed_at, publishedAt: row.observed_at, expiresAt: row.expires_at, recordCount: 1 }));
    for (const [index, row] of rows.entries()) {
      expect(merchantSourceArtifactEvidence({ schema_version: 1, places: [row], review: [] })).toEqual([expected[index]]);
    }
    const combined = merchantSourceArtifactEvidence(artifact).filter((row) => row.sourceKey === "common_market_hours");
    // An unavailable shared page leaves both last publications intact and
    // records the failed check separately for each affected store.
    expect(combined.filter(row => row.outcome === "success")).toEqual(expected);
    const reviews = artifact.review.filter(row => slugs.includes(row.slug));
    expect(combined.filter(row => row.outcome === "failure")).toEqual(
      reviews.map(row => ({ sourceKey: "common_market_hours", kind: "artifact",
        attemptedAt: row.checked_at, outcome: "failure",
        error: `Official merchant hours require review: ${row.reason}. The last schedule was not reverified.` })),
    );
    expect([...new Set(combined.map((row) => row.sourceKey))]).toEqual(["common_market_hours"]);
    expect(combined.reduce((count, row) => count + (row.recordCount ?? 0), 0)).toBe(2);
    expectHonestArtifactOutcomes(combined);

    const checkedAt = new Date(Math.max(...rows.map(row => Date.parse(row.observed_at))) + 60_000).toISOString();
    const held = merchantSourceArtifactEvidence({
      schema_version: 1, places: rows,
      review: slugs.map(slug => ({ slug, checked_at: checkedAt, reason: "source_unavailable" })),
    });
    expect(held.filter(row => row.outcome === "success")).toEqual(expected);
    expect(held.filter(row => row.outcome === "failure")).toEqual(slugs.map(() => expect.objectContaining({
      sourceKey: "common_market_hours", attemptedAt: checkedAt, error: expect.stringContaining("source_unavailable"),
    })));
    expectHonestArtifactOutcomes(held);
  });

  it("preserves the original source observations, expiry, and newer failed review attempt", () => {
    const original = merchantFixture();
    const artifact = structuredClone(original);
    artifact.review.push({ slug: artifact.places[0].slug, checked_at: "2026-10-20T10:00:00.000Z", reason: "unparseable_or_conflicted" });
    const evidence = merchantSourceArtifactEvidence(artifact);
    expect(evidence.filter((row) => row.outcome === "success")).toHaveLength(4);
    expect(evidence.find((row) => row.sourceKey === "brewers_alley_hours" && row.outcome === "success")).toMatchObject({ publishedAt: original.places[0].observed_at, expiresAt: original.places[0].expires_at, recordCount: 1 });
    expect(evidence.find((row) => row.outcome === "failure")).toMatchObject({ sourceKey: "brewers_alley_hours", attemptedAt: "2026-10-20T10:00:00.000Z" });
    expectHonestArtifactOutcomes(evidence);
    expect(evidence.find((row) => row.outcome === "failure")?.publishedAt).toBeUndefined();
    expect(merchantSourceArtifactEvidence({ ...artifact, places: [{ ...artifact.places[0], source_url: "https://unapproved.example/" }] })).toEqual([]);
  });
  it("withholds park success when reviewed geometry changes without losing other evidence", async () => {
    const original = (await import("@/data/md-state-parks.geojson.json")).default;
    const changed = structuredClone(original);
    changed.features[0].geometry.coordinates = changed.features[1].geometry.coordinates;
    vi.resetModules();
    vi.doMock("@/data/md-state-parks.geojson.json", () => ({ default: changed }));
    try {
      const evidenceModule = await import("./source-artifact-evidence");
      const ids = evidenceModule.bundledSourceArtifactEvidence().map(row => row.sourceKey);
      expect(ids).not.toContain("md_dnr_owned_state_parks");
      expect(ids).toContain("fcpl_branch_hours");
    } finally {
      vi.doUnmock("@/data/md-state-parks.geojson.json");
      vi.resetModules();
    }
  });

  it("monitors a bundled held source as old publication plus failed verification without blocking the other source evidence", async () => {
    const artifact = merchantFixture();
    const held = artifact.places[0];
    const checkedAt = "2026-10-20T10:00:00.000Z";
    artifact.review.push({ slug: held.slug, checked_at: checkedAt, reason: "unparseable_or_conflicted" });
    vi.resetModules();
    vi.doMock("@/data/places-merchant-hours.json", () => ({ default: artifact }));
    try {
      const { bundledSourceArtifactEvidence: bundledHeldEvidence } = await import("./source-artifact-evidence");
      const evidence = bundledHeldEvidence();
      expect(new Set(evidence.map((row) => row.sourceKey)).size).toBe(10);
      expect(evidence.find(row => row.sourceKey === "md_dnr_owned_state_parks")).toMatchObject({ outcome: "success", recordCount: 5 });
      expect(evidence.filter((row) => row.sourceKey === "brewers_alley_hours")).toHaveLength(2);
      expect(evidence.find((row) => row.sourceKey === "brewers_alley_hours" && row.outcome === "success")).toMatchObject({ publishedAt: held.observed_at, succeededAt: held.observed_at, expiresAt: held.expires_at });
      expect(evidence.find((row) => row.outcome === "failure")).toMatchObject({ sourceKey: "brewers_alley_hours", attemptedAt: checkedAt });
      for (const sourceKey of ["fcpl_branch_hours", "gravel_grind_hours", "beans_belfry_hours", "dublin_roasters_hours"]) expect(evidence.find((row) => row.sourceKey === sourceKey && row.outcome === "success")).toBeDefined();
      expectHonestArtifactOutcomes(evidence);
    } finally {
      vi.doUnmock("@/data/places-merchant-hours.json");
      vi.resetModules();
    }
  });
});

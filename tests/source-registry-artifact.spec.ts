import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { describe, expect, it } from "vitest";
import GENERATED from "@/data/source-registry.generated.json" with { type: "json" };
import {
  KEYED_FEEDS,
  KEYLESS_FEEDS,
} from "@/lib/integrations/feed-registry";
import { buildSourceRegistryArtifact } from "@/../scripts/build-source-registry";

describe("generated source registry", () => {
  it("limits the park comparison to the five reviewed, owned interests", () => {
    const source = GENERATED.find(row => row.id === "md_dnr_owned_state_parks")!;
    expect(source.collection).toBe("workflow");
    if (!source.url) throw new Error("Missing DNR comparison URL");
    const query = new URL(source.url);
    expect(query.pathname).toMatch(/MD_ProtectedLands\/FeatureServer\/0\/query$/);
    expect(query.searchParams.get("where")).toBe("OBJECTID IN (156,162,441,486,496) AND LandIntere='OWN'");
    expect(query.searchParams.get("f")).toBe("geojson");
    expect(query.searchParams.get("outSR")).toBe("4326");
  });

  it("executes the real CLI from repository paths containing spaces", () => {
    const root = mkdtempSync(join(tmpdir(), "radius source registry "));
    mkdirSync(join(root, "data")); mkdirSync(join(root, "src/data"), { recursive: true });
    writeFileSync(join(root, "data/sources.yaml"), "sources:\n  - id: fixture\n    name: Official fixture\n    status: active\n    collection: workflow\n    refresh_cadence: daily\n");
    execFileSync(process.execPath, [resolve("node_modules/tsx/dist/cli.mjs"), resolve("scripts/build-source-registry.ts")], { cwd: root, timeout: 10000 });
    expect(JSON.parse(readFileSync(join(root, "src/data/source-registry.generated.json"), "utf8"))).toMatchObject([{ id: "fixture" }]);
  });

  it("is an exact projection of data/sources.yaml", () => {
    const manifest = readFileSync(resolve("data/sources.yaml"), "utf8");
    expect(GENERATED).toEqual(buildSourceRegistryArtifact(manifest));
  });

  it("only joins feed configuration to manifest source ids", () => {
    const ids = new Set(GENERATED.map((source) => source.id));
    const configuredIds = [...KEYED_FEEDS, ...KEYLESS_FEEDS].flatMap(
      (feed) => feed.sourceIds ?? [],
    );
    expect(
      configuredIds.filter((sourceId) => !ids.has(sourceId)),
    ).toEqual([]);
    expect(new Set(configuredIds).size).toBe(configuredIds.length);
  });

  it("requires rows only from invariant baseline datasets", () => {
    expect(
      GENERATED.filter((source) => source.rowsRequired)
        .map((source) => source.id)
        .sort(),
    ).toEqual([
      "md_dnr_owned_state_parks",
      "nws_forecast",
      "open_brewery_db",
      "transit_gtfs",
    ]);
  });

  it("allows non-publication only for the bounded on-demand address lookup", () => {
    expect(
      GENERATED.filter(
        (source) => source.publicationApplicability === "not_applicable",
      ).map((source) => source.id),
    ).toEqual(["fc_address_points_complete"]);
  });

  it("maps cron-ingest run slugs to their manifest sources", () => {
    const byId = new Map(GENERATED.map((source) => [source.id, source]));

    expect(byId.get("fcpl_libraries")?.evidenceAliases).toContain(
      "frederick.librarycalendar.com",
    );
    expect(byId.get("fcvfra_events")?.evidenceAliases).toContain(
      "fcvfra.com",
    );
  });

  it("keeps the operational metadata needed to trace a source", () => {
    const brewery = GENERATED.find((source) => source.id === "open_brewery_db");

    expect(brewery).toMatchObject({
      url: "https://api.openbrewerydb.org/v1/breweries?by_state=maryland&per_page=200",
      license: "open, attribution requested",
      refreshCadence: "weekly",
      snapshotCadence: "daily",
      changeCadence: null,
      schemaFile: "schemas/open_brewery_db.json",
      transformFile: "transforms/open_brewery_db.ts",
    });
  });

  it("fails closed on health fields that could silently suppress a source", () => {
    const base = `
sources:
  - id: county
    name: County calendar
    owner: Frederick County
    status: active
    collection: runtime
    refresh_cadence: hourly
`;
    expect(() =>
      buildSourceRegistryArtifact(base.replace("status: active", "status: actve")),
    ).toThrow('county: unsupported source status "actve".');
    expect(() =>
      buildSourceRegistryArtifact(`${base}    rows_required: "true"\n`),
    ).toThrow("county: rows_required must be true or false.");
    expect(() =>
      buildSourceRegistryArtifact(
        `${base}    publication_applicability: sometimes\n`,
      ),
    ).toThrow(
      'county: unsupported publication_applicability "sometimes".',
    );
    expect(() =>
      buildSourceRegistryArtifact(
        `${base}    publication_applicability: true\n`,
      ),
    ).toThrow(
      'county: unsupported publication_applicability "true".',
    );
    expect(() =>
      buildSourceRegistryArtifact(
        `${base}    publication_applicability: not_applicable\n`,
      ),
    ).toThrow(
      "county: publication_applicability=not_applicable requires an active runtime source with on_demand cadence, rows_required=false, and no snapshot or change cadence.",
    );
    expect(() =>
      buildSourceRegistryArtifact(
        `${base.replace("refresh_cadence: hourly", "refresh_cadence: on_demand")}    publication_applicability: not_applicable\n    rows_required: true\n`,
      ),
    ).toThrow(
      "county: publication_applicability=not_applicable requires an active runtime source with on_demand cadence, rows_required=false, and no snapshot or change cadence.",
    );
    expect(() =>
      buildSourceRegistryArtifact(
        `${base.replace("refresh_cadence: hourly", "refresh_cadence: on_demand")}    publication_applicability: not_applicable\n    snapshot_cadence: daily\n`,
      ),
    ).toThrow(
      "county: publication_applicability=not_applicable requires an active runtime source with on_demand cadence, rows_required=false, and no snapshot or change cadence.",
    );
    expect(() =>
      buildSourceRegistryArtifact(`${base}    evidence_aliases: county\n`),
    ).toThrow("county: evidence_aliases must contain non-empty strings.");
    expect(() =>
      buildSourceRegistryArtifact(
        base.replace("refresh_cadence: hourly", "refresh_cadence: houryl"),
      ),
    ).toThrow('county: unsupported refresh_cadence "houryl".');
    expect(() =>
      buildSourceRegistryArtifact(`${base}    snapshot_cadence: dayly\n`),
    ).toThrow('county: unsupported snapshot_cadence "dayly".');
    expect(() =>
      buildSourceRegistryArtifact(`${base}    change_cadence: houryl\n`),
    ).toThrow('county: unsupported change_cadence "houryl".');
    expect(() =>
      buildSourceRegistryArtifact(
        `${base}    snapshot_cadence: "daily (best effort)"\n`,
      ),
    ).toThrow(
      'county: unsupported snapshot_cadence "daily (best effort)".',
    );
  });
});

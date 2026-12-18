import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import { merchantHoursForPlace, MERCHANT_HOURS_SOURCES, type MerchantHoursArtifact } from "@/lib/merchant-hours";
import { parseMerchantOfficialHours } from "../scripts/lib/merchant-official-hours";
import { reportHoursCoverage, summarizeHours } from "../scripts/hours-coverage";

const asOf = new Date("2026-10-20T12:00:00Z");
const place = { slug: "sample-cafe", category: "coffee", name: "Sample Cafe" };
const verified = {
  ...place, hours: { mon: [{ open: "09:00", close: "17:00" }] },
  hours_verified: true, hours_updated_at: "2026-10-15T12:00:00Z",
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("offline hours reporting", () => {
  it("checks the public gate, clock and 48-hour horizon independently of Google observations", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const places = [
      verified,
      { ...verified, slug: "expired", hours_updated_at: "2026-10-13T11:59:59Z" },
      { ...place, slug: "historical" },
      { ...place, slug: "unknown" },
      { ...verified, slug: "unconfirmed", hours_verified: false },
      { ...verified, slug: "evidence-missing", hours_source: "first_party" },
    ];
    expect(await summarizeHours({
      asOf, places,
      hoursInventory: { historical: { hasSchedule: true, observedAt: "2026-08-01T10:00:00Z" } },
      googleObservations: ["2026-10-13T12:00:00Z", "2026-10-13T11:59:59Z", "2026-10-21T12:00:00Z", undefined],
    })).toEqual({
      current: 1, qualified_current: 0, stale: 2, unknown: 2, needs_review: 1, total: 6, expiring: 1,
      google: { total: 4, fresh: 1 },
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("counts a qualified table without increasing ordinary coverage", async () => {
    const source = MERCHANT_HOURS_SOURCES.find(item => item.slug === "gravel-and-grind-frederick")!;
    const raw = parseMerchantOfficialHours(source, {
      url: source.url, observedAt: "2026-10-19T23:24:50.964Z",
      html: readFileSync("tests/fixtures/merchant-hours/gravel-and-grind.html", "utf8"),
    }, asOf);
    raw.qualification = { scope: "kitchen", label: "Kitchen hours", note: "Only kitchen service is confirmed.", usage: "display_only" };
    const merchantHours: MerchantHoursArtifact = { schema_version: 1, places: [raw], review: [] };
    const cafe = { slug: raw.slug, category: source.category, name: raw.source_name, website: source.url };
    const approved = merchantHoursForPlace(cafe, merchantHours, asOf);
    const places = [{ ...cafe, hours: approved.hours, hours_verified: true, hours_updated_at: approved.observedAt }];
    expect(await summarizeHours({ asOf, places, merchantHours, googleObservations: null }))
      .toMatchObject({ qualified_current: 1, current: 0, google: null });
  });

  it("leaves counts unknown when inputs fail and never infers writes from the gate", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubEnv("GITHUB_STEP_SUMMARY", "");
    vi.stubEnv("HOURS_STEWARD_ELIGIBLE", "false");
    await reportHoursCoverage(now => ({ asOf: now, places: [place, place], googleObservations: [] }));
    expect(log).toHaveBeenCalledWith(expect.stringContaining("gate: held"));
    expect(log).toHaveBeenCalledWith(expect.stringContaining("database writes: unknown"));
    expect(log).toHaveBeenCalledWith(expect.stringContaining("observations unknown"));
    vi.stubEnv("HOURS_STEWARD_ELIGIBLE", "true");
    await reportHoursCoverage(now => ({ asOf: now, places: [place], googleObservations: null }));
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining("gate: eligible"));
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining("Snapshot row count failed validation"));
  });

  it("reports the existing steward gate before collection, even on a paid hold", () => {
    const jobs = (name: string) => parse(readFileSync(`.github/workflows/${name}.yml`, "utf8")).jobs;
    const steward = jobs("data-steward");
    const steps = steward["official-hours"].steps as { run?: string; env?: Record<string, string> }[];
    const index = steps.findIndex(step => step.run?.includes("scripts/hours-coverage.ts"));
    expect(index).toBeGreaterThan(0);
    expect(index).toBeLessThan(steps.findIndex(step => step.run?.includes("npm run refresh:official-hours")));
    expect(steps[index].env).toEqual({ HOURS_STEWARD_ELIGIBLE: steward.steward.if });
    expect(jobs("feed-health").health.steps.at(-1).env.HOURS_STEWARD_ELIGIBLE).toBe(steward.steward.if);
  });
});

"use client";

import { useState, type FormEvent } from "react";
import {
  Building2,
  ExternalLink,
  GraduationCap,
  LocateFixed,
  Recycle,
  Search,
  Vote,
} from "lucide-react";
import type { MyAddressCivicReport } from "@/lib/integrations/my-address-civic";

const EXAMPLES = [
  { label: "101 N Court St, Frederick", query: "101 N Court St, Frederick, MD" },
  { label: "3501 Urbana Pike, Urbana", query: "3501 Urbana Pike, Frederick, MD" },
] as const;

const LEVEL_LABEL: Record<"elementary" | "middle" | "high", string> = {
  elementary: "Elementary",
  middle: "Middle",
  high: "High",
};

export default function MyAddressLookup() {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<MyAddressCivicReport | null>(null);

  async function runLookup(params: URLSearchParams) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/civic/address?${params.toString()}`);
      const payload = (await res.json().catch(() => null)) as
        | (MyAddressCivicReport & { error?: string })
        | null;
      if (!res.ok || !payload || payload.error) {
        setReport(null);
        setError(payload?.error || "Could not look up civic services for that address.");
        return;
      }
      setReport(payload);
    } catch {
      setReport(null);
      setError("Lookup failed. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    const params = new URLSearchParams({ q: trimmed });
    void runLookup(params);
  }

  function handleLocate() {
    if (!("geolocation" in navigator)) {
      setError("Location access is unavailable in this browser. Enter an address instead.");
      return;
    }
    setLoading(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const params = new URLSearchParams({
          lat: String(pos.coords.latitude),
          lng: String(pos.coords.longitude),
        });
        void runLookup(params);
      },
      () => {
        setLoading(false);
        setError("Could not read your location. Enter a Frederick County street address instead.");
      },
      { enableHighAccuracy: false, timeout: 8000 },
    );
  }

  return (
    <section
      aria-labelledby="my-address-heading"
      className="border-y py-4"
      style={{ borderColor: "var(--app-border)" }}
    >
      <div className="space-y-1">
        <p
          className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em]"
          style={{ color: "var(--app-cool-text)" }}
        >
          My address lookup · Live County &amp; City GIS
        </p>
        <h2
          id="my-address-heading"
          className="text-[20px] font-bold leading-tight tracking-tight"
          style={{ color: "var(--app-ink)" }}
        >
          Recycling day, FCPS schools, voting &amp; NAC
        </h2>
        <p className="text-[13px] leading-snug" style={{ color: "var(--app-ink-2)" }}>
          Enter any Frederick County address to query official County and City GIS layers live.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="mt-3 flex flex-wrap gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
            style={{ color: "var(--app-ink-3)" }}
            aria-hidden
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Street address (e.g. 101 N Court St, Frederick)"
            aria-label="Frederick County street address"
            className="min-h-11 w-full rounded-[var(--app-radius-md)] border bg-[var(--app-bg-elevated)] py-2 pl-9 pr-3 text-[14px]"
            style={{ borderColor: "var(--app-border)", color: "var(--app-ink)" }}
          />
        </div>
        <button
          type="submit"
          disabled={loading || query.trim().length < 4}
          className="inline-flex min-h-11 items-center justify-center rounded-[var(--app-radius-md)] px-4 text-[14px] font-semibold text-white disabled:opacity-50"
          style={{ background: "var(--app-brand)" }}
        >
          {loading ? "Checking..." : "Look up"}
        </button>
        <button
          type="button"
          onClick={handleLocate}
          disabled={loading}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--app-radius-md)] border px-3 text-[13px] font-medium"
          style={{ borderColor: "var(--app-border)", color: "var(--app-ink)" }}
        >
          <LocateFixed className="h-4 w-4" aria-hidden />
          Near me
        </button>
      </form>

      <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px]">
        <span style={{ color: "var(--app-ink-3)" }}>Try:</span>
        {EXAMPLES.map((ex) => (
          <button
            key={ex.query}
            type="button"
            onClick={() => {
              setQuery(ex.query);
              void runLookup(new URLSearchParams({ q: ex.query }));
            }}
            className="underline"
            style={{ color: "var(--app-cool-text)" }}
          >
            {ex.label}
          </button>
        ))}
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-3 text-[13px] font-medium"
          style={{ color: "var(--app-link)" }}
        >
          {error}
        </p>
      ) : null}

      {report ? (
        <div
          className="mt-4 divide-y border-t"
          style={{ borderColor: "var(--app-border)" }}
        >
          <div className="py-2.5">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: "var(--app-ink-3)" }}>
              Matched location
            </p>
            <p className="mt-0.5 text-[14px] font-semibold" style={{ color: "var(--app-ink)" }}>
              {report.label}
            </p>
          </div>

          {report.recycling ? (
            <div className="flex items-start justify-between gap-3 py-3">
              <div className="min-w-0 space-y-0.5">
                <p className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: "var(--app-forest-text)" }}>
                  <Recycle className="h-3.5 w-3.5" aria-hidden />
                  County curbside recycling
                </p>
                <p className="text-[15px] font-semibold" style={{ color: "var(--app-ink)" }}>
                  {report.recycling.label}
                  {report.recycling.color ? ` (${report.recycling.color} zone)` : ""}
                </p>
                {report.recycling.pickupCode ? (
                  <p className="text-[12px]" style={{ color: "var(--app-ink-3)" }}>
                    Route {report.recycling.pickupCode} · Biweekly County recycling schedule
                  </p>
                ) : null}
              </div>
              <a
                href={report.recycling.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 shrink-0 items-center gap-1 text-[12px] font-medium underline"
                style={{ color: "var(--app-link)" }}
              >
                Calendar
                <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            </div>
          ) : null}

          {report.city.inCityLimits ? (
            <div className="flex items-start justify-between gap-3 py-3">
              <div className="min-w-0 space-y-0.5">
                <p className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: "var(--app-cool-text)" }}>
                  <Building2 className="h-3.5 w-3.5" aria-hidden />
                  City of Frederick
                </p>
                <p className="text-[15px] font-semibold" style={{ color: "var(--app-ink)" }}>
                  {report.city.nac ? `NAC ${report.city.nac}` : "Inside City limits"}
                  {report.city.councilDistrict ? ` · Council District ${report.city.councilDistrict}` : ""}
                </p>
                {report.city.bulkTrashWeek ? (
                  <p className="text-[12px]" style={{ color: "var(--app-ink-3)" }}>
                    Bulk trash schedule code: {report.city.bulkTrashWeek}
                  </p>
                ) : null}
              </div>
              <a
                href={report.city.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 shrink-0 items-center gap-1 text-[12px] font-medium underline"
                style={{ color: "var(--app-link)" }}
              >
                City refuse
                <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            </div>
          ) : null}

          {report.schools.length > 0 ? (
            <div className="py-3">
              <p className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: "var(--app-ink-3)" }}>
                <GraduationCap className="h-3.5 w-3.5" aria-hidden />
                FCPS school attendance zones
              </p>
              <dl className="mt-2 space-y-2">
                {report.schools.map((school) => (
                  <div
                    key={school.level}
                    className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5"
                  >
                    <dt className="font-mono text-[11px] uppercase tracking-[0.08em]" style={{ color: "var(--app-ink-3)" }}>
                      {LEVEL_LABEL[school.level]}
                    </dt>
                    <dd className="text-right text-[14px] font-semibold" style={{ color: "var(--app-ink)" }}>
                      {school.website ? (
                        <a
                          href={school.website}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline"
                          style={{ color: "var(--app-link)" }}
                        >
                          {school.name}
                        </a>
                      ) : (
                        school.name
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}

          {report.voting ? (
            <div className="flex items-start justify-between gap-3 py-3">
              <div className="min-w-0 space-y-0.5">
                <p className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: "var(--app-ink-3)" }}>
                  <Vote className="h-3.5 w-3.5" aria-hidden />
                  Voting &amp; elected districts
                </p>
                {report.voting.pollingPlace ? (
                  <p className="text-[15px] font-semibold" style={{ color: "var(--app-ink)" }}>
                    {report.voting.pollingPlace}
                  </p>
                ) : null}
                {report.voting.pollingAddress ? (
                  <p className="text-[12px]" style={{ color: "var(--app-ink-2)" }}>
                    {report.voting.pollingAddress}
                  </p>
                ) : null}
                <p className="font-mono text-[11px]" style={{ color: "var(--app-ink-3)" }}>
                  {[
                    report.voting.precinct ? `Precinct ${report.voting.precinct}` : null,
                    report.voting.countyCouncilDistrict ? `County Council ${report.voting.countyCouncilDistrict}` : null,
                    report.voting.legislativeDistrict ? `MD District ${report.voting.legislativeDistrict}` : null,
                    report.voting.congressionalDistrict ? `US House MD-${report.voting.congressionalDistrict}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <a
                href={report.voting.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 shrink-0 items-center gap-1 text-[12px] font-medium underline"
                style={{ color: "var(--app-link)" }}
              >
                Elections
                <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

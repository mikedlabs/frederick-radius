"use client";

import { useMemo, useState } from "react";
import { Navigation, ShieldCheck } from "lucide-react";
import type { CountyEmergencyShelter } from "@/lib/integrations/fc-public-safety";

const mapsHref = (query: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

export default function CountySheltersSection({
  shelters,
}: {
  shelters: CountyEmergencyShelter[];
}) {
  const [filter, setFilter] = useState("");
  const [expanded, setExpanded] = useState(false);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return shelters;
    return shelters.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q) ||
        s.address.toLowerCase().includes(q),
    );
  }, [shelters, filter]);

  if (shelters.length === 0) return null;

  const visible = expanded || filter.trim().length > 0 ? filtered : filtered.slice(0, 6);

  return (
    <section aria-label="Designated county emergency shelters" className="space-y-3">
      <div className="space-y-1">
        <p
          className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em]"
          style={{ color: "var(--app-cool-text)" }}
        >
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
          Frederick County GIS · {shelters.length} designated sites
        </p>
        <h2 className="text-[20px] font-bold tracking-tight" style={{ color: "var(--app-ink)" }}>
          Emergency shelter sites
        </h2>
        <p className="text-[13px] leading-relaxed" style={{ color: "var(--app-ink-2)" }}>
          Shelters open only when Frederick County Emergency Management activates
          them during a disaster. Check County emergency notices before heading out.
        </p>
      </div>

      <input
        type="search"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder="Filter shelters by town or school name"
        aria-label="Filter emergency shelters"
        className="min-h-11 w-full rounded-[var(--app-radius-md)] border bg-[var(--app-bg-elevated)] px-3 py-2 text-[14px]"
        style={{ borderColor: "var(--app-border)", color: "var(--app-ink)" }}
      />

      <div className="divide-y border-t" style={{ borderColor: "var(--app-border)" }}>
        {visible.map((shelter) => (
          <div
            key={shelter.id}
            className="flex items-center justify-between gap-3 py-2.5"
          >
            <div className="min-w-0">
              <p className="text-[14px] font-semibold leading-snug" style={{ color: "var(--app-ink)" }}>
                {shelter.name}
              </p>
              <p className="text-[12px] leading-snug" style={{ color: "var(--app-ink-3)" }}>
                {shelter.address}, {shelter.city}
              </p>
              <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: "var(--app-forest-text)" }}>
                {[
                  shelter.hasGenerator ? "Generator" : null,
                  shelter.hasKitchen ? "Kitchen" : null,
                  shelter.redCrossDesignated ? "Red Cross site" : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || "County shelter site"}
              </p>
            </div>
            <a
              href={mapsHref(`${shelter.name}, ${shelter.address}, ${shelter.city}`)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 shrink-0 items-center gap-1 text-[12px] font-semibold underline"
              style={{ color: "var(--app-link)" }}
              aria-label={`Directions to ${shelter.name}`}
            >
              <Navigation className="h-3.5 w-3.5" aria-hidden />
              Map
            </a>
          </div>
        ))}
      </div>

      {filtered.length > 6 && filter.trim().length === 0 ? (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex min-h-11 items-center text-[13px] font-semibold underline"
          style={{ color: "var(--app-cool-text)" }}
        >
          {expanded ? "Show fewer shelters" : `Show all ${filtered.length} designated shelters`}
        </button>
      ) : null}
    </section>
  );
}

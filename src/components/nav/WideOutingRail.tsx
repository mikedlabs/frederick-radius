"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowRight, Bookmark, CalendarDays, Clock, MapPin, Route } from "lucide-react";
import { usePathname } from "next/navigation";
import { canonicalRoutePathname } from "@/lib/canonical-pathname";
import { useSavedList } from "@/hooks/useSaved";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { townOutingForScope } from "@/data/town-outings";
import { getScope, scopeToParam, scopeTownSlug, subscribeScopeChange } from "@/lib/scope";
import { CategoryShapeGlyph } from "@/components/place/CategoryBadge";
import type { CategoryFamilyId } from "@/lib/category-visuals";

const OUTING_META_KEY = "fr:saved-outing-meta:v1";
const OUTING_META_EVENT = "fr:saved-outing-meta";

const HIDDEN_RAIL_PREFIXES = [
  "/privacy",
  "/terms",
  "/emergency",
  "/settings",
  "/about",
  "/trust",
  "/access",
  "/contacts",
  "/report",
  "/submit",
];

type StoredOutingMeta = {
  title?: string;
  startLabel?: string;
  mainLabel?: string;
  loopSlugs?: string[];
};

/**
 * SATNA #4 — Persistent right-hand Saved Outing & Field-Guide Filter rail
 * rendered on wide desktop viewports (>= 1536px / 2xl) beside the reading
 * column so wide monitors display a cohesive 3-column field-guide spread
 * (Left navigation rail | Center guide index | Right Saved Outing rail).
 */
export default function WideOutingRail() {
  const pathname = canonicalRoutePathname(usePathname());
  const saved = useSavedList();
  const scope = useSyncExternalStore(subscribeScopeChange, getScope, () => null);
  const townSlug = scopeTownSlug(scope);
  const townName = townSlug ? MUNICIPALITY_BY_SLUG[townSlug]?.name ?? "Frederick County" : "Frederick County";
  const outing = townOutingForScope(townSlug);
  const [storedMeta, setStoredMeta] = useState<StoredOutingMeta | null>(null);

  useEffect(() => {
    const readMeta = () => {
      try {
        const raw = window.localStorage.getItem(OUTING_META_KEY);
        if (!raw) {
          setStoredMeta(null);
          return;
        }
        const parsed = JSON.parse(raw) as StoredOutingMeta;
        setStoredMeta({
          title: typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.trim() : undefined,
          startLabel: typeof parsed.startLabel === "string" && parsed.startLabel.trim() ? parsed.startLabel.trim() : undefined,
          mainLabel: typeof parsed.mainLabel === "string" && parsed.mainLabel.trim() ? parsed.mainLabel.trim() : undefined,
          loopSlugs: Array.isArray(parsed.loopSlugs)
            ? parsed.loopSlugs.filter((s): s is string => typeof s === "string" && s.length > 0)
            : undefined,
        });
      } catch {
        // Ignore storage errors.
      }
    };
    readMeta();
    window.addEventListener("storage", readMeta);
    window.addEventListener(OUTING_META_EVENT, readMeta);
    return () => {
      window.removeEventListener("storage", readMeta);
      window.removeEventListener(OUTING_META_EVENT, readMeta);
    };
  }, []);

  const savedPlaces = saved.filter((item) => item.type === "place");
  const savedEvents = saved.filter((item) => item.type === "event");
  const hasSavedOuting = savedPlaces.length > 0 || Boolean(storedMeta?.title);
  const scopeParam = scopeToParam(scope ?? "county");
  const hideRail = HIDDEN_RAIL_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  if (hideRail) return null;

  const activeLoopSlugs =
    hasSavedOuting && storedMeta?.loopSlugs && storedMeta.loopSlugs.length > 0
      ? storedMeta.loopSlugs
      : [...outing.stopSlugs];
  const mapRouteHref = `/map?in=${encodeURIComponent(outing.municipality)}&town=${encodeURIComponent(outing.municipality)}&loop=${encodeURIComponent(activeLoopSlugs.join(","))}`;
  const displayTitle = hasSavedOuting && storedMeta?.title ? storedMeta.title : outing.title;
  const displayStart = hasSavedOuting && storedMeta?.startLabel ? storedMeta.startLabel : outing.startPoint;
  const displayMain = hasSavedOuting && storedMeta?.mainLabel ? storedMeta.mainLabel : outing.mainStop;
  const isTodayOrSaved = pathname === "/today" || pathname === "/my-radius";

  const quickFilters: ReadonlyArray<{
    href: string;
    label: string;
    family?: CategoryFamilyId;
    icon?: typeof Clock;
  }> = [
    { href: `/open-now?in=${encodeURIComponent(scopeParam)}`, label: "Confirmed open", icon: Clock },
    { href: `/nearby?c=coffee&in=${encodeURIComponent(scopeParam)}`, label: "Coffee", family: "coffee" },
    { href: `/nearby?c=food&in=${encodeURIComponent(scopeParam)}`, label: "Food & dining", family: "food" },
    { href: `/nearby?c=parks&in=${encodeURIComponent(scopeParam)}`, label: "Parks & trails", family: "outdoors" },
    { href: `/events?in=${encodeURIComponent(scopeParam)}`, label: "Upcoming events", icon: CalendarDays },
  ];

  return (
    <aside
      aria-label="Saved outing and quick filters"
      data-wide-outing-rail
      className="hidden 2xl:block"
    >
      <div
        className="sticky space-y-5 border-l pl-6"
        style={{
          top: "calc(env(safe-area-inset-top, 0px) + var(--app-topbar-h, 56px) + 20px)",
          borderColor: "var(--app-border)",
        }}
      >
        {/* Active Saved Outing summary (avoid duplicating default outing on /today when nothing is saved) */}
        <section
          aria-label="Your saved outing"
          className="rounded-[var(--app-radius-lg)] border p-4"
          style={{
            borderColor: "var(--app-border-strong)",
            background: "var(--app-bg-elevated-solid)",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <p className="telemetry-mono text-[10.5px] font-bold uppercase tracking-[0.09em]" style={{ color: "var(--app-link)" }}>
              Saved outing
            </p>
            <span className="telemetry-mono text-[11px] font-semibold" style={{ color: "var(--app-ink-3)" }}>
              {savedPlaces.length} {savedPlaces.length === 1 ? "place" : "places"} · {savedEvents.length} {savedEvents.length === 1 ? "event" : "events"}
            </span>
          </div>
          {isTodayOrSaved && !hasSavedOuting ? (
            <>
              <h2 className="editorial-heading mt-1.5 text-[15.5px] font-extrabold leading-snug" style={{ color: "var(--app-ink)" }}>
                Build your outing
              </h2>
              <p className="mt-1 text-[12.5px] leading-relaxed" style={{ color: "var(--app-ink-2)" }}>
                Swap stops in Today&apos;s outing or save any place across the county to map your own loop.
              </p>
              <div className="mt-3 flex flex-col gap-2">
                <Link
                  href={`/map?in=${encodeURIComponent(scopeParam)}`}
                  prefetch={false}
                  className="tap-44 tactile-press inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[var(--app-radius-md)] px-3.5 text-[13px] font-bold"
                  style={{ background: "var(--app-brand-press)", color: "var(--app-on-brand)" }}
                >
                  <span>Open the county map</span>
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
                {pathname !== "/my-radius" && (
                  <Link
                    href="/my-radius"
                    prefetch={false}
                    className="tap-44 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[var(--app-radius-md)] border px-3 text-[13px] font-semibold"
                    style={{
                      borderColor: "var(--app-border-strong)",
                      background: "var(--app-bg)",
                      color: "var(--app-ink)",
                    }}
                  >
                    <Bookmark className="h-3.5 w-3.5" aria-hidden />
                    <span>Open saved</span>
                  </Link>
                )}
              </div>
            </>
          ) : (
            <>
              <h2 className="editorial-heading mt-1 text-[16px] font-extrabold leading-snug" style={{ color: "var(--app-ink)" }}>
                {displayTitle}
              </h2>
              <dl className="mt-2.5 space-y-1.5 border-y py-2.5 text-[12.5px]" style={{ borderColor: "var(--app-border)" }}>
                <div className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--app-link)" }} aria-hidden />
                  <dt className="font-semibold" style={{ color: "var(--app-ink-3)" }}>Start:</dt>
                  <dd className="truncate font-semibold" style={{ color: "var(--app-ink)" }}>{displayStart}</dd>
                </div>
                <div className="flex items-center gap-2">
                  <Route className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--state-open)" }} aria-hidden />
                  <dt className="font-semibold" style={{ color: "var(--app-ink-3)" }}>Main stop:</dt>
                  <dd className="truncate font-semibold" style={{ color: "var(--app-ink)" }}>{displayMain}</dd>
                </div>
              </dl>
              <div className="mt-3 flex flex-col gap-2">
                <Link
                  href={mapRouteHref}
                  prefetch={false}
                  className="tap-44 tactile-press inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[var(--app-radius-md)] px-3.5 text-[13px] font-bold"
                  style={{ background: "var(--app-brand-press)", color: "var(--app-on-brand)" }}
                >
                  <span>Draw route on map</span>
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
                {pathname !== "/my-radius" && (
                  <Link
                    href="/my-radius"
                    prefetch={false}
                    className="tap-44 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[var(--app-radius-md)] border px-3 text-[13px] font-semibold"
                    style={{
                      borderColor: "var(--app-border-strong)",
                      background: "var(--app-bg)",
                      color: "var(--app-ink)",
                    }}
                  >
                    <Bookmark className="h-3.5 w-3.5" aria-hidden />
                    <span>Manage saved outing</span>
                  </Link>
                )}
              </div>
            </>
          )}
        </section>

        {/* Scoped quick index filters */}
        <section aria-label="Quick field-guide filters" className="space-y-2">
          <p className="telemetry-mono text-[10.5px] font-bold uppercase tracking-[0.09em]" style={{ color: "var(--app-ink-3)" }}>
            Filter {townName}
          </p>
          <ul className="divide-y border-y" style={{ borderColor: "var(--app-border)" }}>
            {quickFilters.map(({ href, label, family, icon: Icon }) => (
              <li key={href}>
                <Link
                  href={href}
                  prefetch={false}
                  className="flex min-h-11 items-center justify-between gap-2 py-2 text-[13.5px] font-semibold transition hover:opacity-80"
                  style={{ color: "var(--app-ink)" }}
                >
                  <span className="flex items-center gap-2.5">
                    {family ? (
                      <CategoryShapeGlyph familyId={family} size="sm" />
                    ) : Icon ? (
                      <Icon className="h-4 w-4 shrink-0" style={{ color: "var(--app-ink-2)" }} aria-hidden />
                    ) : null}
                    <span>{label}</span>
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--app-ink-3)" }} aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </aside>
  );
}

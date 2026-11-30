"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowRight, Check, Flag, MapPin, Pencil, Route } from "lucide-react";
import type { PlaceCardData } from "@/lib/loaders/places";
import { TOWN_OUTINGS, townOutingForScope } from "@/data/town-outings";
import { getScope, scopeTownSlug, subscribeScopeChange } from "@/lib/scope";

const STORAGE_KEY = "fr:saved-outing-meta:v1";
const OUTING_META_EVENT = "fr:saved-outing-meta";

type OutingMeta = {
  title: string;
  startSlug: string;
  mainSlug: string;
};

/**
 * SATNA #5 — Turns the user's Saved list into a named outing with an explicit
 * starting point and one main stop, linked directly to the county map route.
 */
export default function NamedOutingCard({
  places,
}: {
  places: readonly PlaceCardData[];
}) {
  const scope = useSyncExternalStore(subscribeScopeChange, getScope, () => null);
  const townSlug = scopeTownSlug(scope);
  const preset = townOutingForScope(townSlug);

  const defaultTitle = places.length > 0 ? `${preset.title} (My outing)` : preset.title;
  const defaultStart = places[0]?.slug ?? preset.stopSlugs[0] ?? "";
  const suggestedSecondSlug =
    preset.stopSlugs.find((slug) => slug !== defaultStart) ?? preset.stopSlugs[1] ?? defaultStart;
  const defaultMain = places[1]?.slug ?? suggestedSecondSlug;

  const [meta, setMeta] = useState<OutingMeta>({
    title: defaultTitle,
    startSlug: defaultStart,
    mainSlug: defaultMain,
  });
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<OutingMeta>;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate user outing metadata from localStorage
      setMeta((prev) => ({
        title: typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.trim() : prev.title,
        startSlug: typeof parsed.startSlug === "string" && parsed.startSlug ? parsed.startSlug : prev.startSlug,
        mainSlug: typeof parsed.mainSlug === "string" && parsed.mainSlug ? parsed.mainSlug : prev.mainSlug,
      }));
    } catch {
      // Ignore storage read errors.
    }
  }, []);

  const placeBySlug = new Map(places.map((p) => [p.slug, p]));
  const startPlace = placeBySlug.get(meta.startSlug) ?? places[0] ?? null;
  // When only 1 place is saved, pair it with the town outing's distinct main stop
  // instead of repeating the same venue for both Start and Main stop.
  const mainPlace =
    places.length > 1
      ? placeBySlug.get(meta.mainSlug) ??
        places.find((p) => p.slug !== startPlace?.slug) ??
        places[0] ??
        null
      : null;
  const fallbackMainStop =
    preset.mainStop !== startPlace?.name ? preset.mainStop : preset.startPoint;
  const fallbackMainSlug =
    preset.stopSlugs.find((slug) => slug !== startPlace?.slug) ?? null;
  const startLabel = startPlace?.name ?? preset.startPoint;
  const mainLabel = mainPlace?.name ?? fallbackMainStop;

  const computeLoopSlugs = (nextStart: PlaceCardData | null, nextMain: PlaceCardData | null) =>
    places.length > 0
      ? [
          ...(nextStart ? [nextStart.slug] : []),
          ...(nextMain && nextMain.slug !== nextStart?.slug
            ? [nextMain.slug]
            : !nextMain && fallbackMainSlug
              ? [fallbackMainSlug]
              : []),
          ...places
            .map((p) => p.slug)
            .filter((s) => s !== nextStart?.slug && s !== nextMain?.slug),
        ].slice(0, 6)
      : [...preset.stopSlugs];

  const loopSlugs = computeLoopSlugs(startPlace, mainPlace);

  const persist = (next: OutingMeta) => {
    setMeta(next);
    try {
      const nextStart = placeBySlug.get(next.startSlug) ?? places[0] ?? null;
      const nextMain =
        places.length > 1
          ? placeBySlug.get(next.mainSlug) ??
            places.find((p) => p.slug !== nextStart?.slug) ??
            null
          : null;
      const nextPayload = {
        ...next,
        startLabel: nextStart?.name ?? preset.startPoint,
        mainLabel: nextMain?.name ?? fallbackMainStop,
        loopSlugs: computeLoopSlugs(nextStart, nextMain),
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextPayload));
      window.dispatchEvent(new Event(OUTING_META_EVENT));
    } catch {
      // Ignore storage write errors.
    }
  };

  const mapHref = `/map?loop=${encodeURIComponent(loopSlugs.join(","))}`;

  return (
    <section
      aria-labelledby="named-outing-heading"
      data-satna-named-outing
      className="rounded-[var(--app-radius-lg)] border p-4"
      style={{
        borderColor: "var(--app-border-strong)",
        background: "var(--app-bg-elevated-solid)",
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p
            className="telemetry-mono text-[10.5px] font-bold uppercase tracking-[0.09em]"
            style={{ color: "var(--app-link)" }}
          >
            Named outing · {loopSlugs.length} {loopSlugs.length === 1 ? "stop" : "stops"}
          </p>
          {editing ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <label htmlFor="saved-outing-title-input" className="sr-only">
                Outing name
              </label>
              <input
                id="saved-outing-title-input"
                type="text"
                value={meta.title}
                onChange={(event) => persist({ ...meta, title: event.target.value })}
                className="min-h-11 flex-1 rounded-[var(--app-radius-sm)] border px-3 text-[15px] font-bold"
                style={{
                  borderColor: "var(--app-control-border)",
                  background: "var(--app-bg)",
                  color: "var(--app-ink)",
                }}
                maxLength={80}
              />
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="tap-44 inline-flex min-h-11 items-center gap-1 rounded-[var(--app-radius-sm)] px-3 text-[13px] font-semibold"
                style={{ background: "var(--app-ink)", color: "var(--app-bg)" }}
              >
                <Check className="h-4 w-4" aria-hidden />
                <span>Done</span>
              </button>
            </div>
          ) : (
            <h2
              id="named-outing-heading"
              className="editorial-heading mt-0.5 text-[19px] font-extrabold leading-tight"
              style={{ color: "var(--app-ink)" }}
            >
              {meta.title || defaultTitle}
            </h2>
          )}
        </div>
        {!editing && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            aria-label="Edit outing name and stops"
            className="tap-44 inline-flex min-h-11 items-center gap-1.5 rounded-[var(--app-radius-sm)] border px-3 text-[12.5px] font-semibold"
            style={{
              borderColor: "var(--app-border)",
              background: "var(--app-bg-sunken)",
              color: "var(--app-ink-2)",
            }}
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden />
            <span>Rename</span>
          </button>
        )}
      </div>

      <div
        className="mt-3 grid gap-2.5 border-y py-3 text-[13px] sm:grid-cols-2"
        style={{ borderColor: "var(--app-border)" }}
      >
        <div className="flex flex-col gap-1">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.07em]" style={{ color: "var(--app-ink-3)" }}>
            <MapPin className="h-3.5 w-3.5" style={{ color: "var(--app-link)" }} aria-hidden />
            Starting point
          </span>
          {places.length > 1 ? (
            <select
              aria-label="Choose starting point"
              value={startPlace?.slug ?? ""}
              onChange={(event) => persist({ ...meta, startSlug: event.target.value })}
              className="min-h-11 rounded-[var(--app-radius-sm)] border px-2.5 text-[13.5px] font-semibold"
              style={{
                borderColor: "var(--app-border-strong)",
                background: "var(--app-bg)",
                color: "var(--app-ink)",
              }}
            >
              {places.map((place) => (
                <option key={place.slug} value={place.slug}>
                  {place.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="font-semibold" style={{ color: "var(--app-ink)" }}>
              {startLabel}
            </span>
          )}
        </div>

        <div className="flex flex-col gap-1">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.07em]" style={{ color: "var(--app-ink-3)" }}>
            <Flag className="h-3.5 w-3.5" style={{ color: "var(--state-open)" }} aria-hidden />
            Main stop
          </span>
          {places.length > 1 ? (
            <select
              aria-label="Choose main stop"
              value={mainPlace?.slug ?? ""}
              onChange={(event) => persist({ ...meta, mainSlug: event.target.value })}
              className="min-h-11 rounded-[var(--app-radius-sm)] border px-2.5 text-[13.5px] font-semibold"
              style={{
                borderColor: "var(--app-border-strong)",
                background: "var(--app-bg)",
                color: "var(--app-ink)",
              }}
            >
              {places.map((place) => (
                <option key={place.slug} value={place.slug}>
                  {place.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="font-semibold" style={{ color: "var(--app-ink)" }}>
              {mainLabel}
            </span>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Link
          href={mapHref}
          prefetch={false}
          className="tap-44 tactile-press inline-flex min-h-11 items-center gap-1.5 rounded-[var(--app-radius-md)] px-4 text-[13px] font-bold"
          style={{ background: "var(--app-brand-press)", color: "var(--app-on-brand)" }}
        >
          <Route className="h-4 w-4" aria-hidden />
          <span>Open outing on map</span>
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
        <span className="text-[12px]" style={{ color: "var(--app-ink-3)" }}>
          Or start from {TOWN_OUTINGS.length} ready-made town routes on Map
        </span>
      </div>
    </section>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { CategoryShapeGlyph } from "@/components/place/CategoryBadge";
import { CATEGORY_BY_SLUG } from "@/data/categories";
import { MUNICIPALITIES, MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { clientPlaces } from "@/lib/loaders/places-client";
import {
  computeFrederickGoldenHour,
  fetchUsgsFrederickGauges,
} from "@/lib/civic/municipalRadar";
import { curatedPhotoUrl, getLandmarkPhoto } from "@/lib/integrations/wikimedia";
import { sequencePlacesForNow } from "@/lib/now/temporalNowEngine";
import { resolveWithElasticRadiusFallback } from "@/lib/spatial/elasticRadiusFallback";

export const revalidate = 300;

export const metadata: Metadata = {
  title: "Live Radius Embed",
  robots: { index: false, follow: true },
};

export default async function EmbedScopePage({
  params,
  searchParams,
}: {
  params: Promise<{ scope: string }>;
  searchParams: Promise<{ theme?: string }>;
}) {
  const { scope } = await params;
  const sp = await searchParams;
  const normalizedScope = scope.trim().toLowerCase();
  const isLight = sp.theme === "light";

  const town =
    normalizedScope === "county" || normalizedScope === "all"
      ? null
      : MUNICIPALITY_BY_SLUG[normalizedScope] ?? null;

  const now = new Date();
  const [goldenHour, gauges] = await Promise.all([
    Promise.resolve(computeFrederickGoldenHour(now)),
    fetchUsgsFrederickGauges(),
  ]);

  const canonicalPlaces = clientPlaces(now);
  const placeBySlug = new Map(canonicalPlaces.map((p) => [p.slug, p]));
  const candidates = canonicalPlaces.map((p) => ({
    ...p,
    hasCuratedPhoto: Boolean(getLandmarkPhoto(p.slug)),
  }));
  const sequenced = sequencePlacesForNow(candidates, { now, limit: 120 });
  const elastic = resolveWithElasticRadiusFallback(
    sequenced.items.map((item) => {
      const full = placeBySlug.get(item.slug);
      return {
        ...item,
        geom: full?.geom ?? null,
      };
    }),
    town?.slug ?? null,
    { limit: 4 },
  );

  const scopeTitle = town ? town.name : "Frederick County";
  const exploreHref = town
    ? `/map?in=${encodeURIComponent(town.slug)}`
    : "/map";

  const monocacy = gauges[0];
  const townCount = MUNICIPALITIES.filter((m) => m.type !== "unincorporated").length;

  return (
    <div
      data-appearance={isLight ? "light" : "dark"}
      data-embed-widget={normalizedScope}
      className="min-h-dvh p-3 sm:p-5"
      style={{
        background: "var(--app-bg)",
        color: "var(--app-ink)",
      }}
    >
      <div
        className="mx-auto max-w-xl rounded-[var(--app-radius-xl)] border p-4 sm:p-5"
        style={{
          borderColor: "var(--app-border)",
          background: "var(--app-bg-elevated-solid)",
        }}
      >
        {/* Crisp Visual Header */}
        <header className="flex items-center justify-between gap-3">
          <div>
            <p
              className="telemetry-mono text-[11px] font-bold uppercase tracking-[0.12em]"
              style={{ color: "var(--app-live-text)" }}
            >
              {sequenced.window.headline}
            </p>
            <h1 className="editorial-heading mt-0.5 text-[22px] font-extrabold leading-tight">
              {scopeTitle} Live Pulse
            </h1>
          </div>
          <Link
            href={exploreHref}
            target="_blank"
            rel="noopener noreferrer"
            className="tactile-press inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-[var(--app-radius-md)] px-3.5 text-[12.5px] font-bold"
            style={{
              background: "var(--app-brand)",
              color: "var(--app-on-brand)",
            }}
          >
            <span>Open Map</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </header>

        {/* 3 Scannable Visual Metric Tiles */}
        <div className="mt-4 grid grid-cols-3 gap-2">
          <div
            className="rounded-[var(--app-radius-md)] border p-2.5"
            style={{
              borderColor: "var(--app-border)",
              background: "var(--app-surface-interactive)",
            }}
          >
            <p className="text-[11px] font-semibold" style={{ color: "var(--app-ink-2)" }}>
              Sunset
            </p>
            <p className="telemetry-mono mt-0.5 text-[15px] font-extrabold">
              {goldenHour.sunsetLabel}
            </p>
          </div>
          <div
            className="rounded-[var(--app-radius-md)] border p-2.5"
            style={{
              borderColor: "var(--app-border)",
              background: "var(--app-surface-interactive)",
            }}
          >
            <p className="text-[11px] font-semibold" style={{ color: "var(--app-ink-2)" }}>
              Monocacy
            </p>
            <p className="telemetry-mono mt-0.5 text-[15px] font-extrabold">
              {monocacy?.gageHeightFt != null ? `${monocacy.gageHeightFt} ft` : "Normal"}
            </p>
          </div>
          <div
            className="rounded-[var(--app-radius-md)] border p-2.5"
            style={{
              borderColor: "var(--app-border)",
              background: "var(--app-surface-interactive)",
            }}
          >
            <p className="text-[11px] font-semibold" style={{ color: "var(--app-ink-2)" }}>
              Coverage
            </p>
            <p className="telemetry-mono mt-0.5 text-[15px] font-extrabold">
              {townCount} Towns
            </p>
          </div>
        </div>

        {/* 4 Visual Photo / Icon Discovery Cards */}
        <ul className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {elastic.results.map(({ item, corridorBadge }) => {
            const photo = getLandmarkPhoto(item.slug);
            const thumbSrc = photo ? curatedPhotoUrl(photo, 200) : null;
            const catLabel = CATEGORY_BY_SLUG[item.category]?.name ?? item.category;
            const townLabel =
              MUNICIPALITY_BY_SLUG[item.municipality]?.name ?? item.municipality;

            return (
              <li key={item.slug}>
                <Link
                  href={`/places/${encodeURIComponent(item.slug)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tactile-press flex items-center gap-3 rounded-[var(--app-radius-lg)] border p-2.5"
                  style={{
                    borderColor: "var(--app-border)",
                    background: "var(--app-surface-interactive)",
                  }}
                >
                  {thumbSrc ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbSrc}
                      alt=""
                      width={48}
                      height={48}
                      className="h-12 w-12 shrink-0 rounded-[var(--app-radius-md)] object-cover"
                    />
                  ) : (
                    <div
                      aria-hidden
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[var(--app-radius-md)] border"
                      style={{
                        borderColor: "var(--app-border)",
                        background: "var(--app-bg-sunken)",
                      }}
                    >
                      <CategoryShapeGlyph slug={item.category} size="md" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-bold leading-snug">
                      {item.name}
                    </p>
                    <p className="mt-0.5 truncate text-[11.5px]" style={{ color: "var(--app-ink-2)" }}>
                      {corridorBadge
                        ? corridorBadge.split(" (")[0]
                        : item.openRightNow
                          ? `Open · ${catLabel}`
                          : `${catLabel} · ${townLabel}`}
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>

        <footer
          className="mt-3.5 flex items-center justify-between border-t pt-3 text-[12px]"
          style={{ borderColor: "var(--app-border)" }}
        >
          <span style={{ color: "var(--app-ink-2)" }}>Frederick Radius</span>
          <Link
            href={exploreHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-bold"
            style={{ color: "var(--app-link)" }}
          >
            <span>Open on Frederick Radius</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </footer>
      </div>
    </div>
  );
}

"use client";

import { useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { Camera, Expand, MapPin } from "lucide-react";
import type { LngLat } from "@/lib/geo";
import PhotoLightbox from "@/components/ui/PhotoLightbox";
import { PAPER_CREAM_BLUR } from "@/lib/blur-placeholder";
import { PlaceCardPhotoCredit } from "@/components/place/PlaceCardPhoto";
import { CategoryShapeGlyph } from "@/components/place/CategoryBadge";
import { categoryVisualForSlug } from "@/lib/category-visuals";
import {
  isPlacePhotoFailureSignal, recordPlaceCardPhotoResult, selectedPlaceCardPhoto,
  type PlaceCardPhotoPlan, type PlaceCardPhotoSource, type PlaceCardPhotoState,
} from "@/lib/place-card-photo";

// Keep existing MapPeek and source-contract imports compatible. The utility
// lives in the photo library so the hero can open the viewer without a cycle.
export { isPlacePhotoFailureSignal, placePhotoFailureSignalSrc } from "@/lib/place-card-photo";

/** Own both the image and its geometry: an exhausted plan cannot leave a
 * full-height photo placeholder. When no verified photo exists, state that
 * plainly with the place's unified category mark rather than faking imagery. */
export default function PlaceHeroMedia({
  plan, name, aspectRatio, width, height, size, priority,
  skyTop, skyBottom, golden, children, slug, location, category, categoryLabel,
}: {
  plan: PlaceCardPhotoPlan;
  name: string;
  aspectRatio: "16/10" | "16/9" | "4/3" | "1/1";
  width: number;
  height: number;
  size: "card" | "hero";
  slug?: string;
  location?: LngLat & { town: string };
  category?: string;
  categoryLabel?: string;
  priority: boolean;
  googleMapsUri?: string;
  skyTop?: string;
  skyBottom?: string;
  golden: boolean;
  children: ReactNode;
}) {
  const [state, setState] = useState<PlaceCardPhotoState | null>(null);
  const [viewer, setViewer] = useState<{ source: PlaceCardPhotoSource; name: string } | null>(null);
  const source = selectedPlaceCardPhoto(plan, state);
  const loaded = Boolean(source && state?.planKey === plan.key && state.loadedSrc === source.src);
  const isRemoteWikimedia = source?.kind === "curated" && source.src.startsWith("https://commons.wikimedia.org/");
  const family = categoryVisualForSlug(category);

  const image = source ? (
    <Image key={source.src} src={source.src} alt={source.alt || name}
      width={width} height={height} unoptimized={source.kind === "google" || isRemoteWikimedia}
      priority={priority} fetchPriority={priority ? "high" : "auto"}
      sizes={size === "hero" ? "(max-width: 720px) 100vw, 720px" : "(max-width: 720px) 50vw, 360px"}
      placeholder="blur" blurDataURL={PAPER_CREAM_BLUR}
      className={`absolute inset-0 z-0 h-full w-full object-cover${size === "hero" ? " ken-burns" : ""}`}
      style={source.kind !== "google" ? { objectPosition: source.objectPosition } : undefined}
      onLoad={(event) => {
        const result = isPlacePhotoFailureSignal(event.currentTarget) ? "failed" : "loaded";
        setState((current) => recordPlaceCardPhotoResult(plan, current, source.src, result));
      }}
      onError={() => setState((current) => recordPlaceCardPhotoResult(plan, current, source.src, "failed"))} />
  ) : null;

  return (
    <>
      {!source && size === "hero" ? (
        <div
          data-place-hero
          data-place-hero-plate
          data-place-hero-size={size}
          data-place-hero-source="none"
          data-place-photo-failed={plan.sources.length > 0 || undefined}
          className="relative flex w-full flex-col justify-between gap-4 overflow-hidden border-b px-4 py-5 sm:flex-row sm:items-center sm:px-6"
          style={{
            background: "var(--app-bg-sunken)",
            borderColor: "var(--app-border)",
          }}
        >
          <div className="flex min-w-0 items-start gap-3.5">
            <div
              data-place-hero-seal
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[var(--app-radius-md)] border"
              style={{
                background: family.tintVar,
                borderColor: "var(--app-border)",
              }}
            >
              <CategoryShapeGlyph familyId={family.id} size="lg" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  data-place-hero-pill
                  className="text-caption font-bold uppercase tracking-[0.08em]"
                  style={{ color: family.textVar }}
                >
                  {categoryLabel ?? family.label}
                </span>
                {location?.town && (
                  <span className="text-meta" style={{ color: "var(--app-ink-3)" }}>
                    · {location.town}
                  </span>
                )}
              </div>
              <p className="text-body font-semibold leading-snug" style={{ color: "var(--app-ink)" }}>
                No photo on file yet
              </p>
              <p className="max-w-[52ch] text-meta-lg leading-snug" style={{ color: "var(--app-ink-2)" }}>
                We only show verified photos of this exact place rather than generic stand-ins.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {slug && location && Number.isFinite(location.lat) && Number.isFinite(location.lng) && (
              <Link
                href={`/map?place=${encodeURIComponent(slug)}`}
                prefetch={false}
                className="tap-44 tactile-press inline-flex min-h-11 items-center gap-1.5 rounded-[var(--app-radius-md)] border px-3 text-meta-lg font-semibold"
                style={{
                  borderColor: "var(--app-control-border)",
                  background: "var(--app-bg-elevated-solid)",
                  color: "var(--app-ink)",
                }}
              >
                <MapPin className="h-3.5 w-3.5 shrink-0" style={{ color: family.textVar }} aria-hidden />
                <span>Open on map</span>
              </Link>
            )}
            <Link
              href="/submit/place"
              prefetch={false}
              className="tap-44 tactile-press inline-flex min-h-11 items-center gap-1.5 rounded-[var(--app-radius-md)] border px-3 text-meta-lg font-semibold"
              style={{
                borderColor: "var(--app-border-strong)",
                background: "transparent",
                color: "var(--app-ink-2)",
              }}
            >
              <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>Share a photo</span>
            </Link>
          </div>
        </div>
      ) : (
        <div
          data-place-hero
          data-place-hero-size={size}
          data-place-hero-source={source?.kind ?? "none"}
          data-place-photo-failed={!source && plan.sources.length > 0 || undefined}
          className={`relative w-full overflow-hidden${size === "hero" && source ? " max-h-[38vh]" : ""}`}
          style={source ? { aspectRatio } : { height: size === "hero" ? 148 : 96 }}
        >
          {children}
          {source && size === "hero" ? (
            <button
              type="button"
              aria-label={`View ${name} photo`}
              aria-haspopup="dialog"
              aria-busy={!loaded}
              className="group absolute inset-0 z-0 h-full w-full cursor-zoom-in overflow-hidden border-0 p-0 text-left focus-visible:outline-none"
              onClick={() => setViewer({ source, name })}
            >
              {image}
              <span aria-hidden className="pointer-events-none absolute inset-1 z-20 rounded-sm border-2 border-transparent group-focus-visible:border-[var(--app-brand)]" />
              <span aria-hidden className="pointer-events-none absolute bottom-3 right-3 z-20 inline-flex items-center gap-1.5 rounded-[var(--app-radius-sm)] bg-black/70 px-2.5 py-1.5 text-caption font-semibold text-white backdrop-blur-sm">
                <Expand className="h-3.5 w-3.5" /> View photo
              </span>
            </button>
          ) : image}
          {source && skyTop && skyBottom && (
            <>
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 z-10"
                style={{ mixBlendMode: "soft-light", background: `linear-gradient(165deg, color-mix(in srgb, ${skyTop} 24%, transparent) 0%, transparent 46%, color-mix(in srgb, ${skyBottom} 32%, transparent) 100%)` }}
              />
              {golden && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 z-10"
                  style={{ background: "radial-gradient(120% 80% at 85% 8%, color-mix(in srgb, var(--app-brand) 16%, transparent) 0%, transparent 60%)" }}
                />
              )}
            </>
          )}
        </div>
      )}
      <PlaceCardPhotoCredit source={source} loaded={loaded} />
      {viewer && (
        <PhotoLightbox
          key={viewer.source.src}
          sources={[viewer.source]}
          alt={viewer.name}
          onClose={() => setViewer(null)}
        />
      )}
    </>
  );
}

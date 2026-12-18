"use client";

import { Fragment, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { Surface } from "@/components/ui/Row";
import PlaceCardPhoto, { PlaceCardPhotoCredit } from "./PlaceCardPhoto";
import { usePlacePhotoData } from "@/components/place/usePlacePhoto";
import { CATEGORY_BY_SLUG } from "@/data/categories";
import type { PlaceCardData } from "@/lib/loaders/places";
import OpenClosedDot from "./OpenClosedDot";
import { formatDistance } from "@/lib/geo";
import SaveButton from "@/components/saved/SaveButton";
import { usePlaceSheet } from "./PlaceSheetProvider";
import { haptic } from "@/lib/haptics";
import { subscribeToEvidenceClock } from "@/components/ui/FreshnessChip";
import { mayAssertOpenState } from "@/lib/hours-freshness";
import { isDisplayOnlyHours, isScheduleEvidenceCurrent } from "@/lib/hours";
import PlaceStatus from "./PlaceStatus";
import HoursEvidence from "./HoursEvidence";
import { knownFor } from "@/lib/cuisine";
import { ArrowUpRight, Star, NotebookPen, PawPrint } from "lucide-react";
import { CategoryShapeGlyph } from "./CategoryBadge";
import { categoryVisualForSlug } from "@/lib/category-visuals";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { directionsHref } from "@/lib/map/directionsHref";
import SourceBadge from "./SourceBadge";
import discoveryStyles from "./NearbyDiscoveryCard.module.css";
import PlaceCategoryArtwork from "./PlaceCategoryArtwork";
import { nearbyParksPhotoPlan } from "@/lib/nearby-parks-layout";
import FieldNoteTag from "./FieldNoteTag";
import { ReasonChipRow } from "@/components/ui/ReasonChip";
import { placeReasons, type PlaceReasonChip } from "@/lib/place-reasons";
import { placeCardPhotoPlan, recordPlaceCardPhotoResult, selectedPlaceCardPhoto, type PlaceCardPhotoResult, type PlaceCardPhotoState } from "@/lib/place-card-photo";

const subscribeReady = () => () => {};

/**
 * PlaceCard — the shared business card across browse and recommendation
 * surfaces. A verified, individually attributable place photo leads when one
 * is available; the category mark is the fallback. The canonical loader has
 * already removed shared, mismatched, or unattributed images.
 */

/**
 * "What people rave about" — only when there is a real Google rating
 * with enough reviews to mean something (≥20). Honest: most DFP rows
 * have no rating and simply show nothing, never a fabricated score.
 */
function Rave({
  rating,
  count,
  className = "",
}: {
  rating?: number;
  count?: number;
  className?: string;
}) {
  if (!rating || !count || count < 20) return null;
  return (
    <span
      className={`inline-flex items-center gap-1 text-meta font-semibold tabular-nums ${className}`}
      style={{ color: "var(--app-ink-2)" }}
      title={`${rating.toFixed(1)} from ${count.toLocaleString()} Google reviews`}
    >
      <Star className="h-3 w-3" strokeWidth={0} fill="var(--app-warning)" aria-hidden />
      {rating.toFixed(1)}
      <span className="text-xs font-normal" translate="no">Google Maps</span>
    </span>
  );
}

/**
 * The category mark: the leading glyph when no eligible photo is available.
 * PLAIN TOOL: the bare category glyph in muted ink, with no tile, tint,
 * border or ring. It signals type without pretending to be a photograph of
 * the place. `size` sets the slot the glyph sits in, so text beside it keeps
 * its alignment; the glyph itself stays 24px.
 */
function CategoryMark({
  category,
  size = 24,
}: {
  category: string;
  color?: string;
  size?: number;
}) {
  return (
    <span
      aria-hidden
      data-place-category-mark
      className="flex shrink-0 items-center justify-center"
      style={{ width: Math.max(24, size) }}
    >
      <CategoryShapeGlyph slug={category} size={size >= 36 ? "lg" : "md"} />
    </span>
  );
}

/** Each reason tone's readable text color in both appearances. */
const REASON_TEXT: Record<PlaceReasonChip["tone"], string> = {
  open: "var(--app-forest-text)",
  verified: "var(--app-forest-text)",
  near: "var(--app-cool-text)",
  free: "var(--app-cool-text)",
  rated: "var(--app-accent-text)",
  neutral: "var(--app-ink-2)",
};

/**
 * The row's reasons as one muted line of plain text. Only the first label
 * carries its semantic color; the rest read in muted ink, so a row never
 * stacks several colored tags. Each separator is bound to the label before it
 * with a no-break space, so a wrapped line never starts with a dot. The
 * place's field-notes or deal label, when it has one, joins the same line.
 */
function ReasonLabels({
  reasons,
  tag,
}: {
  reasons: PlaceReasonChip[];
  tag?: { label: string; title: string; color: string; kind: "field-note" | "deal-hook" } | null;
}) {
  const items: { key: string; label: string; color: string; title?: string; tagKind?: string }[] = [
    ...reasons.map((r, i) => ({ key: `${r.label}-${i}`, label: r.label, color: REASON_TEXT[r.tone] })),
    ...(tag ? [{ key: `tag-${tag.kind}`, label: tag.label, color: tag.color, title: tag.title, tagKind: tag.kind }] : []),
  ];
  if (items.length === 0) return null;
  return (
    <p
      className="text-[0.8125rem] leading-snug [text-wrap:pretty]"
      style={{ color: "var(--app-ink-2)" }}
      aria-label="Reasons this is shown"
    >
      {items.map((item, i) => (
        <Fragment key={item.key}>
          <span
            data-place-reason-label
            data-field-note-tag={item.tagKind === "field-note" || undefined}
            data-deal-hook-tag={item.tagKind === "deal-hook" || undefined}
            title={item.title}
            className={i === 0 ? "font-semibold" : undefined}
            style={i === 0 ? { color: item.color } : undefined}
          >
            {item.label}
          </span>
          {i < items.length - 1 ? (
            <>
              <span aria-hidden data-place-reason-separator style={{ color: "var(--app-ink-3)" }}>{"\u00a0\u00b7"}</span>{" "}
            </>
          ) : null}
        </Fragment>
      ))}
    </p>
  );
}

/**
 * One text line for the narrow cards: a lead fact, then the distance. The
 * lead truncates and the distance never does, because this line is the only
 * place the card states it. When both cannot fit, the distance wraps to a
 * line of its own. The separator sits in the distance's leading 10px and the
 * row is pulled left by the same 10px, so a separator that would start a line
 * falls outside the paragraph and is clipped.
 */
function FactAndDistance({
  lead,
  distance_m,
  className,
}: {
  lead?: ReactNode;
  distance_m?: number;
  className: string;
}) {
  if (!lead && distance_m === undefined) return null;
  return (
    <p className={`overflow-hidden ${className}`} style={{ color: "var(--app-ink-3)" }}>
      <span className="-ml-2.5 flex flex-wrap items-baseline">
        {lead && <span className="min-w-0 truncate pl-2.5">{lead}</span>}
        {distance_m !== undefined && (
          <span className="flex shrink-0 whitespace-nowrap tabular-nums">
            <span aria-hidden className="w-2.5 text-center">·</span>
            <span data-place-distance>{formatDistance(distance_m)}</span>
          </span>
        )}
      </span>
    </p>
  );
}

export default function PlaceCard({
  place: supplied,
  compact = false,
  variant = "row",
  // Default OFF for dense-list variants (row/tile/grid), where a repeated
  // badge becomes "chip soup" down the margin; ON for the prominent
  // answer/feature lead. Override explicitly anywhere it's wanted.
  showSource = variant === "answer" || variant === "feature",
  neutral = false,
  lazyPhoto = false,
  discoverySurface,
  discoveryIntent,
  hoursInMeta = false,
}: {
  place: PlaceCardData;
  compact?: boolean;
  variant?: "row" | "feature" | "tile" | "grid" | "answer" | "discovery";
  /** Hydrate the photo on scroll; set by surfaces that withhold inline
   *  photo URLs from their payload. */
  lazyPhoto?: boolean;
  /** Nearby alone uses a compact address-led layout; other discovery callers keep their existing cards. */
  discoverySurface?: "nearby";
  /** Parks uses only exact bundled imagery and a compact contextual card. */
  discoveryIntent?: "parks";
  /** Row only, for lists that answer "open now, near me" (Nearby). The muted
   *  meta line names the town and folds in "Hours not confirmed" when hours
   *  are unknown, and the status line appears only for known hours (open,
   *  closing soon, closed), so a confirmed-open place stands out in its row.
   *  Distance leads the meta line and reason labels are left out. */
  hoursInMeta?: boolean;
  /** Show the source/trust badge. Defaults by variant (off in dense lists,
   *  on for the lead); the full trust tier still lives on the detail sheet. */
  showSource?: boolean;
  /** Neutral mode (the /map in-view list): drop the editorial "why" reason
   *  chips (Local favorite, Hidden gem, Top rated, Near {landmark}, walk time)
   *  so the card just reflects the place — name, category, open/closed — with
   *  no app-chosen verdicts. Open/closed still shows via PlaceStatus. */
  neutral?: boolean;
  /** Legacy: extra photos for the old answer photo strip. The shared card uses
   *  the canonical hero only; kept in the type so existing callers compile. */
  galleryPhotos?: string[];
}) {
  // A saved card can outlive its server verdict. Subscribe to a boolean so
  // rows only rerender when their own evidence actually expires.
  const hoursAreCurrent = () => {
    const now = new Date();
    return mayAssertOpenState(supplied.hours_verified, supplied.hours_updated_at, now)
      && (!supplied.hours || (!isDisplayOnlyHours(supplied.hours)
        && isScheduleEvidenceCurrent(supplied.hours, now)));
  };
  // A serialized verdict can already be stale before hydration.
  const current = useSyncExternalStore(subscribeToEvidenceClock, hoursAreCurrent, hoursAreCurrent);
  const place: PlaceCardData = current || supplied.open_status.state === "unknown" || supplied.open_status.state === "unverified"
    ? supplied : { ...supplied, hours_verified: false, open_status: { state: "unknown" } };
  // Nearby answer rows use the compact media slot so a 320px phone keeps room
  // for the name, the distance and the hours note.
  const compactMedia = compact || (variant === "row" && hoursInMeta);
  const photoWidth = variant === "row" ? (compactMedia ? 56 : 88) : variant === "grid" ? 180 : variant === "tile" ? 244 : 360;
  const parksDiscovery = variant === "discovery" && discoverySurface === "nearby" && discoveryIntent === "parks";
  const inlinePlan = parksDiscovery ? nearbyParksPhotoPlan(place.slug, photoWidth) : placeCardPhotoPlan(place, photoWidth);
  // Reviewed owner/landmark images are already available locally. Hydrate
  // only rows with no eligible inline source, keeping the county payload slim
  // and the existing viewport/batch limits intact.
  const { photoData, anchorRef: photoAnchorRef } = usePlacePhotoData(
    place.slug, !parksDiscovery && (variant === "row" || variant === "discovery") && lazyPhoto && inlinePlan.sources.length === 0,
  );
  const photoPlan = !parksDiscovery && photoData ? placeCardPhotoPlan({ ...place, ...photoData }, photoWidth) : inlinePlan;
  const mountedPhotoPlanKey = useRef(photoPlan.key);
  useLayoutEffect(() => { mountedPhotoPlanKey.current = photoPlan.key; }, [photoPlan.key]);
  const [photoState, setPhotoState] = useState<PlaceCardPhotoState | null>(null);
  const photo = selectedPlaceCardPhoto(photoPlan, photoState);
  const photoLoaded = photoState?.planKey === photoPlan.key && photoState.loadedSrc === photo?.src;
  const onPhotoResult = (src: string, result: PlaceCardPhotoResult) => {
    setPhotoState((state) => mountedPhotoPlanKey.current === photoPlan.key
      ? recordPlaceCardPhotoResult(photoPlan, state, src, result)
      : state);
  };
  const interactionReady = useSyncExternalStore(subscribeReady, () => true, () => false);
  const cat = CATEGORY_BY_SLUG[place.category];
  const catVisual = categoryVisualForSlug(place.category);
  const color = catVisual.fillVar;
  const { openSheet, prefetchSheet } = usePlaceSheet();
  const warmDetailSheet = () => prefetchSheet?.();
  const openDetail = (event: MouseEvent<HTMLButtonElement>) => {
    haptic("light");
    // Safari pointer taps do not reliably focus buttons before opening a sheet.
    openSheet(place, { returnFocus: event.currentTarget });
  };
  // Chain locations often share the same visible name. Give every card action
  // enough location context for voice control and screen readers to distinguish
  // the downtown result from the one across the county.
  const actionName = place.address
    ? `${place.name} at ${place.address}`
    : place.city
      ? `${place.name} in ${place.city}`
      : place.name;
  // "Known for" — the real descriptive blurb, or null for DFP filler.
  const kf = knownFor(place);
  // Neutral mode drops the editorial "why" chips entirely (the /map list is a
  // reflection of the map, not a ranked pick); open/closed still shows via the
  // variant's PlaceStatus.
  // The source date belongs beside the status. A generic “Hours checked”
  // reason would otherwise take its place and hide a closure.
  const reasons = neutral ? [] : placeReasons(place).filter(reason => reason.kind !== "hours_checked");
  const statusByReasons = place.open_status.state === "open"
    ? <HoursEvidence place={place} />
    : <PlaceStatus place={place} status={place.open_status} />;
  // Every variant that shows chips also prints the distance in its own text
  // line, so the "0.3 mi away" chip would state it twice. Each variant applies
  // its chip cap first and drops the echo second: the seat stays empty instead
  // of being refilled, and no chip appears that the card did not already show.
  const withoutDistanceEcho = (list: PlaceReasonChip[]) => list.filter((r) => r.kind !== "near");
  // Where the card ALSO renders an explicit open indicator (the tile's
  // status dot, the feature/answer PlaceStatus line), the leading "Open"
  // reason chip just echoes it. Drop it there so the visible chips carry
  // NEW signal (Dog-friendly, Local favorite) instead of repeating the
  // dot. Row/grid keep the open chip: there it is the ONLY open signal,
  // so removing it would lose information.
  const nonOpenReasons = reasons.filter(
    (r) => r.kind !== "open_now" && r.kind !== "verified_open",
  );
  const leadReasons = withoutDistanceEcho(nonOpenReasons);

  // Nearby discovery gives an exact place photograph enough room to identify
  // the destination. A missing/exhausted plan keeps a compact, factual card.
  if (variant === "discovery") {
    const nearby = discoverySurface === "nearby";
    const credit = <PlaceCardPhotoCredit source={photo} loaded={photoLoaded} touchTarget />;
    const town = MUNICIPALITY_BY_SLUG[place.municipality]?.name ?? place.city;
    const repeatedFacts = new Set([place.name, cat?.name, place.category, town, "Hours not confirmed"]
      .filter((value): value is string => Boolean(value))
      .map((value) => value.trim().toLocaleLowerCase()));
    const fact = [place.field_note_tip, place.known_for?.[0], kf]
      .find((value) => value?.trim() && !repeatedFacts.has(value.trim().toLocaleLowerCase()));
    const hoursUnknown = place.open_status.state === "unknown" || place.open_status.state === "unverified";
    // The server and first hydration render use the same functioning directions
    // URL. Once interactive, the shared helper selects the device's native map.
    const directions = interactionReady
      ? directionsHref(place.geom.lat, place.geom.lng)
      : `https://www.google.com/maps/dir/?api=1&destination=${place.geom.lat},${place.geom.lng}`;
    return (
      <Surface
        ref={photoAnchorRef}
        data-place-card-variant="discovery"
        data-place-card-surface={discoverySurface}
        data-place-card-slug={place.slug}
        data-nearby-parks-card={parksDiscovery || undefined}
        data-place-card-photo-ready={parksDiscovery ? photoLoaded : undefined}
        data-place-card-has-photo={photo ? "true" : "false"}
        className={nearby ? `${discoveryStyles.card} ${parksDiscovery ? discoveryStyles.parksCard : ""}` : "relative mx-auto w-full min-w-0 max-w-[600px] overflow-hidden rounded-[var(--app-radius-xl)] border bg-[var(--app-bg-elevated-solid)]"}
        style={{ borderColor: "var(--app-border)", boxShadow: "var(--app-elev-1)" }}
      >
        <button
          type="button"
          data-press-target="card"
          onPointerEnter={warmDetailSheet}
          onFocus={warmDetailSheet}
          onClick={openDetail}
          aria-label={`View ${actionName} details`}
          className="group block w-full min-w-0 text-left"
        >
          <span data-press-face className="block">
          {photo && <PlaceCardPhoto source={photo} onResult={onPhotoResult} width={360}
            sizes={parksDiscovery ? "auto, (max-width: 640px) calc(100vw - 32px), 600px" : "(max-width: 640px) calc(100vw - 32px), 600px"}
            deferGoogleBytes={!parksDiscovery && lazyPhoto} />}
          {nearby ? <div className={`${discoveryStyles.body} ${photo ? "" : discoveryStyles.withoutPhoto} ${!photo && !parksDiscovery ? discoveryStyles.illustrated : ""}`}>
            {!photo && (parksDiscovery ? <CategoryMark category={place.category} size={36} />
              : <PlaceCategoryArtwork category={place.category} />)}
            <div className={discoveryStyles.copy}>
              <h3 className={discoveryStyles.title}>{place.name}</h3>
              {!parksDiscovery && <p className={discoveryStyles.eyebrow}>
                <span>{cat?.name ?? place.category}</span>
                {town && <><span aria-hidden>·</span><span>{town}</span></>}
              </p>}
              {parksDiscovery ? town && <p className={discoveryStyles.parkTown}>{town}</p>
                : place.address && <p className={discoveryStyles.address}>{place.address}</p>}
              {(!parksDiscovery || !hoursUnknown || place.distance_m !== undefined) && <div className={discoveryStyles.facts}>
                {parksDiscovery ? <PlaceStatus place={place} status={place.open_status} /> : hoursUnknown ? <span>Hours not confirmed</span> : <PlaceStatus place={place} status={place.open_status} />}
                {place.distance_m !== undefined && <span className={discoveryStyles.distance}>{formatDistance(place.distance_m)}</span>}
              </div>}
              {!parksDiscovery && photo && fact && <p className={discoveryStyles.note}>{fact}</p>}
            </div>
          </div> : <div className={photo ? "p-4" : "flex items-start gap-3 p-3"}>
            {!photo && <CategoryMark category={place.category} size={44} />}
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-meta-lg leading-normal" style={{ color: "var(--app-ink-2)" }}>
                <span>{cat?.name ?? place.category}</span>
                {town && <><span aria-hidden>·</span><span>{town}</span></>}
                {place.distance_m !== undefined && <><span aria-hidden>·</span><span className="tabular-nums">{formatDistance(place.distance_m)}</span></>}
              </p>
              <h3 className={`mt-1 break-words font-semibold leading-[1.15] tracking-[-0.035em] [overflow-wrap:anywhere] ${photo ? "text-heading" : "text-title"}`} style={{ color: "var(--app-ink)" }}>
                {place.name}
              </h3>
              <div className="mt-2 text-meta-lg leading-normal" style={{ color: "var(--app-ink-2)" }}>
                {hoursUnknown ? <span>Hours not confirmed</span> : <PlaceStatus place={place} status={place.open_status} className="!text-meta-lg !text-[var(--app-ink-2)]" />}
              </div>
              {photo && fact && <p className="mt-2 line-clamp-2 text-small leading-[1.45]" style={{ color: "var(--app-ink-2)" }}>{fact}</p>}
            </div>
          </div>}
          </span>
        </button>
        {!parksDiscovery && credit}
        <div className={nearby ? `${discoveryStyles.actions} ${parksDiscovery ? discoveryStyles.parksActions : ""}` : "grid grid-cols-2 gap-2 px-4 pb-4 [&_button]:flex-row [&_button]:gap-2 [&_button]:border [&_button]:border-[var(--app-control-border)] [&_button]:text-meta-lg"}>
          <SaveButton refType="place" refId={place.slug} label={`Save ${actionName}`} barLabel={parksDiscovery ? undefined : "Save"} />
          <a
            href={directions}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Directions to ${actionName}`}
            data-press-target={nearby ? "secondary" : undefined}
            className="flex min-h-[52px] min-w-0 items-center justify-center gap-2 rounded-[var(--app-radius-md)] border px-2 py-2 text-meta-lg font-semibold leading-snug outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-focus)]"
            style={{ borderColor: nearby ? "var(--app-brand)" : "var(--app-control-border)", color: nearby ? "var(--app-on-brand)" : "var(--app-link)" }}
          >
            <span data-press-face={nearby ? "" : undefined} className="inline-flex items-center justify-center gap-2">
              Directions
              {!parksDiscovery && <ArrowUpRight className="h-3.5 w-3.5 shrink-0" strokeWidth={1.9} aria-hidden />}
            </span>
          </a>
        </div>
        {parksDiscovery && credit}
      </Surface>
    );
  }

  // ── FEATURE — the prominent promoted lead (Today "Worth a look", a
  // category page lead). An exact place photo leads when available; the
  // category mark keeps its real facts usable when every source fails.
  if (variant === "feature") {
    return (
      <Surface
        className="tactile relative overflow-hidden rounded-[var(--app-radius-lg)] bg-[var(--app-bg-elevated)]"
        style={{ boxShadow: "var(--app-elev-1), var(--app-edge), var(--app-hi)" }}
      >
        <div aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: color }} />
        <button
          type="button"
          data-press-target="card"
          onPointerEnter={warmDetailSheet}
          onFocus={warmDetailSheet}
          onClick={openDetail}
          aria-label={`View ${actionName} details`}
          className="group block min-h-11 w-full text-left"
        >
          <span data-press-face className="block">
          <PlaceCardPhoto source={photo} onResult={onPhotoResult} />
          <div className="flex items-start gap-3 p-4 pl-5">
            {!photo && <CategoryMark category={place.category} size={46} />}
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <h3 className="min-w-0 flex-1 truncate font-serif text-lg font-semibold tracking-tight" style={{ color: "var(--app-ink)" }}>
                  {place.name}
                </h3>
                {place.distance_m !== undefined && (
                  <span className="shrink-0 whitespace-nowrap text-xs tabular-nums" style={{ color: "var(--app-ink-3)" }}>
                    {formatDistance(place.distance_m)}
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs" style={{ color: "var(--app-ink-3)" }}>
                {cat?.name ?? place.category}
                {(place.known_for?.[0] ?? kf) && (
                  <> · <span style={{ color: "var(--app-ink-2)" }}>{place.known_for?.[0] ?? kf}</span></>
                )}
              </p>
              {place.field_note_tip && (
                <p className="mt-1.5 flex gap-1.5 text-meta leading-snug" style={{ color: "var(--app-ink-2)" }}>
                  <NotebookPen className="mt-[2px] h-3 w-3 shrink-0" strokeWidth={2.25} style={{ color: "var(--app-link)" }} aria-hidden />
                  <span className="line-clamp-2">{place.field_note_tip}</span>
                </p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                <PlaceStatus place={place} status={place.open_status} className="!text-meta" />
                {place.field_notes && !place.field_note_tip ? <FieldNoteTag /> : null}
                {leadReasons.length > 0 ? (
                  <ReasonChipRow reasons={leadReasons} />
                ) : (
                  <Rave rating={place.google_rating} count={place.google_rating_count} />
                )}
              </div>
            </div>
          </div>
          </span>
        </button>
        <PlaceCardPhotoCredit source={photo} loaded={photoLoaded} />
        <div className="absolute right-2.5 top-2.5 z-10">
          <SaveButton refType="place" refId={place.slug} label={`Save ${actionName}`} />
        </div>
      </Surface>
    );
  }

  // ── ANSWER — the funnel's lead pick. Keeps the full honest signal block
  // (open + closing time, why-chips, rating, price, the attributed review
  // snippet), headed by an exact place photo or the category mark.
  if (variant === "answer") {
    const loved = (place.customers_loved ?? []).slice(0, 3);
    return (
      // PLAIN TOOL: the lead pick sits on the page ground. The photo keeps
      // its 6px corners; no fill, paper texture, stripe or lift.
      <Surface data-place-card-variant="answer" className="relative min-w-0">
        <button
          type="button"
          data-press-target="card"
          onPointerEnter={warmDetailSheet}
          onFocus={warmDetailSheet}
          onClick={openDetail}
          aria-label={`View ${actionName} details`}
          className="group block min-h-11 w-full text-left"
        >
          <span data-press-face className="block">
          {photo && <span className="block overflow-hidden rounded-[var(--app-radius-md)]">
            <PlaceCardPhoto source={photo} onResult={onPhotoResult} />
          </span>}
          <div className="space-y-2.5 pt-3">
            <div className="flex items-start gap-3">
              {!photo && <CategoryMark category={place.category} />}
              <div className="min-w-0 flex-1">
                {/* pr-9 clears the absolutely-positioned SaveButton (36px at
                    right-2.5) so the ml-auto distance never renders under it. */}
                <div className={`flex items-center gap-2 ${photo ? "" : "pr-11"}`}>
                  <span className="truncate text-[0.8125rem] font-semibold uppercase tracking-[0.06em]" style={{ color: "var(--app-ink-2)" }}>
                    {cat?.name ?? place.category}
                  </span>
                  {place.distance_m !== undefined && (
                    <span className="ml-auto shrink-0 text-caption font-semibold tabular-nums" style={{ color: "var(--app-ink-3)" }}>
                      {formatDistance(place.distance_m)}
                    </span>
                  )}
                </div>
                <h3 className="mt-0.5 text-balance text-[1.375rem] font-bold leading-[1.15] tracking-[-0.02em]" style={{ color: "var(--app-ink)" }}>
                  {place.name}
                </h3>
              </div>
            </div>
            {kf && (
              <p className="text-body" style={{ color: "var(--app-ink-2)" }}>
                {kf}
              </p>
            )}
            {/* The decision row: open + closing time, rating, price. */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <PlaceStatus place={place} status={place.open_status} />
              <Rave rating={place.google_rating} count={place.google_rating_count} />
              {place.price_band && (
                <span className="text-meta font-semibold" style={{ color: "var(--app-ink-3)" }}>
                  {"$".repeat(place.price_band)}
                </span>
              )}
              {place.field_notes && !place.field_note_tip && <FieldNoteTag />}
            </div>
            {leadReasons.length > 0 && <ReasonChipRow reasons={leadReasons} />}
            {/* Voice line, in priority order: the VERIFIED field note (the moat's
                own intel) leads over a Google review snippet, which leads over the
                "Loved for" tag list. One voice, never stacked. */}
            {place.field_note_tip ? (
              <p className="flex gap-1.5 text-meta-lg leading-snug" style={{ color: "var(--app-ink-2)" }}>
                <NotebookPen className="mt-[2px] h-3.5 w-3.5 shrink-0" strokeWidth={2.25} style={{ color: "var(--app-link)" }} aria-hidden />
                <span className="line-clamp-2">{place.field_note_tip}</span>
              </p>
            ) : loved.length > 0 ? (
              <p className="text-meta" style={{ color: "var(--app-ink-3)" }}>
                <span className="font-semibold" style={{ color: "var(--app-ink-2)" }}>Loved for</span>{" "}
                {loved.join(" · ")}
              </p>
            ) : null}
          </div>
          </span>
        </button>
        <PlaceCardPhotoCredit source={photo} loaded={photoLoaded} />
        <div className="absolute right-2.5 top-2.5 z-10">
          <SaveButton refType="place" refId={place.slug} label={`Save ${actionName}`} />
        </div>
      </Surface>
    );
  }

  // ── TILE — fixed-width card for horizontal shelves. The photo and its
  // sibling credit keep the source links separate from opening and saving.
  if (variant === "tile") {
    const tileReasons = withoutDistanceEcho(nonOpenReasons.slice(0, 2));
    return (
      <Surface
        className="tactile relative w-[244px] shrink-0 overflow-hidden rounded-[var(--app-radius-lg)] border bg-[var(--app-bg-elevated)]"
        style={{
          borderColor: "var(--app-border)",
          boxShadow: "var(--app-elev-1), var(--app-edge), var(--app-hi)",
        }}
      >
        <button
          type="button"
          data-press-target="card"
          onPointerEnter={warmDetailSheet}
          onFocus={warmDetailSheet}
          onClick={openDetail}
          aria-label={`View ${actionName} details`}
          className="group block min-h-11 w-full text-left"
        >
          <span data-press-face className="block">
          <PlaceCardPhoto source={photo} onResult={onPhotoResult} width={244} />
          <div className="space-y-2 p-3.5 pb-4">
            <div className={`flex items-center gap-2.5${!photo ? " pr-9" : ""}`}>
              {!photo && <CategoryMark category={place.category} size={40} />}
              <span className="truncate text-caption font-bold uppercase tracking-[0.1em]" style={{ color: "var(--app-ink)" }}>
                {cat?.name ?? place.category}
              </span>
              <span className="ml-auto">
                <OpenClosedDot status={place.open_status} />
              </span>
            </div>
            <h3 className="text-body font-semibold leading-snug tracking-tight" style={{ color: "var(--app-ink)" }}>
              {place.name}
            </h3>
            {/* Subtitle no longer echoes the category — the uppercase
                header already states it. Lead with what's NEW (known-for),
                then distance; nothing repeated. */}
            <FactAndDistance
              className="text-meta"
              lead={place.known_for?.[0] && <span style={{ color: "var(--app-ink-2)" }}>{place.known_for[0]}</span>}
              distance_m={place.distance_m}
            />
            {place.field_notes ? <FieldNoteTag compact /> : null}
            {tileReasons.length > 0 ? (
              <ReasonChipRow reasons={tileReasons} className="pt-0.5" />
            ) : (
              <Rave rating={place.google_rating} count={place.google_rating_count} className="!text-meta" />
            )}
            {place.open_status.state !== "unknown" && place.open_status.state !== "unverified" &&
              <HoursEvidence place={place} />}
          </div>
          <div aria-hidden className="h-[3px] w-full" style={{ background: color }} />
          </span>
        </button>
        <PlaceCardPhotoCredit source={photo} loaded={photoLoaded} />
        {showSource && (
          <div className="absolute left-2 top-2 z-10">
            <SourceBadge place={place} size="sm" />
          </div>
        )}
        <div className="absolute right-2 top-2 z-10">
          <SaveButton refType="place" refId={place.slug} label={`Save ${actionName}`} />
        </div>
      </Surface>
    );
  }

  // ── GRID — compact responsive cell. Leading category mark, tight text,
  // chips. ~a third the footprint of a tile.
  if (variant === "grid") {
    const gridReasons = withoutDistanceEcho(reasons.slice(0, 2));
    return (
      // PLAIN TOOL: a compact cell on the page ground, with no fill or lift.
      <Surface data-place-card-variant="grid" className="relative min-w-0">
        <button
          type="button"
          data-press-target="card"
          onPointerEnter={warmDetailSheet}
          onFocus={warmDetailSheet}
          onClick={openDetail}
          aria-label={`View ${actionName} details`}
          className="group block min-h-11 w-full text-left"
        >
          <span data-press-face className="block">
          {photo && <span className="block overflow-hidden rounded-[var(--app-radius-md)]">
            <PlaceCardPhoto source={photo} onResult={onPhotoResult} width={180} />
          </span>}
          <div className="flex items-start gap-2.5 py-2.5">
            {!photo && <CategoryMark category={place.category} />}
            <div className="min-w-0 flex-1 space-y-0.5">
              <h3 className="line-clamp-2 text-body font-semibold leading-[1.2] tracking-tight" style={{ color: "var(--app-ink)" }}>
                {place.name}
              </h3>
              <FactAndDistance className="text-caption" lead={cat?.name ?? place.category} distance_m={place.distance_m} />
              {place.field_notes ? <FieldNoteTag compact /> : null}
              {gridReasons.length > 0 ? (
                <>
                  <ReasonChipRow reasons={gridReasons} className="pt-0.5" />
                  {statusByReasons}
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <PlaceStatus place={place} status={place.open_status} className="!text-caption" />
                  <Rave rating={place.google_rating} count={place.google_rating_count} className="!text-caption" />
                </div>
              )}
            </div>
          </div>
          </span>
        </button>
        <PlaceCardPhotoCredit source={photo} loaded={photoLoaded} />
      </Surface>
    );
  }

  // ── ROW — exact photography, a readable name, and one useful facts line.
  // Keep source links outside the detail action and cap reason chips at two.
  const rowReasons = withoutDistanceEcho(reasons.slice(0, 2));
  // The paw carries "dog-friendly" only where no chip already says it
  // (compact rows hide the chips, so they keep the paw).
  const showPaw = (place.tags ?? []).includes("dog-friendly")
    && (compact || !rowReasons.some((r) => r.kind === "dog_friendly"));
  // The same label as text, for the reasons line: it joins that one muted
  // line instead of adding a second colored tag beside it.
  // The compact place payload cannot establish the date of a specific offer.
  const rowTag = place.field_notes
    ? { label: "Field notes", title: "Local notes on file", color: "var(--app-brand-text)", kind: "field-note" as const }
    : null;
  const inlineTag = place.field_notes ? <FieldNoteTag compact /> : null;
  const rowHoursUnknown = place.open_status.state === "unknown" || place.open_status.state === "unverified";
  const rowTown = MUNICIPALITY_BY_SLUG[place.municipality]?.name ?? place.city;
  const rowRated = Boolean(place.google_rating && (place.google_rating_count ?? 0) >= 20);
  // Nearby rows keep this line to hours, rating and price; the field-notes
  // or deal tag stays on the place sheet so a dense answer list stays calm.
  const rowFacts = (
    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <PlaceStatus place={place} status={place.open_status} />
      <Rave rating={place.google_rating} count={place.google_rating_count} />
      {place.price_band && (
        <span className="text-meta font-medium" style={{ color: "var(--app-ink-3)" }}>
          {"$".repeat(place.price_band)}
        </span>
      )}
      {!hoursInMeta && inlineTag}
    </div>
  );
  return (
    // PLAIN TOOL: a ruled row on the page ground. No card, no lift, no
    // category stripe; the row ends in one hairline and the list's last row
    // may drop it where the section already draws a rule.
    <Surface variant="ruled" data-place-row className="relative">
      <button
        type="button"
        data-press-target="card"
        onPointerEnter={warmDetailSheet}
        onFocus={warmDetailSheet}
        onClick={openDetail}
        aria-label={`View ${actionName} details`}
        className="absolute inset-0 z-0 rounded-[var(--app-radius-sm)] text-left"
      >
        <span data-press-face="outline" aria-hidden />
      </button>
      {/* pr-1 leaves room for the Save control's 44px hit extender, so the
          row never scrolls sideways now that it no longer clips. */}
      <div className="flex items-stretch gap-3 py-3 pr-1">
        {/* MEDIA IN ROWS: a thumbnail only when a real photo exists. Without
            one the slot keeps the photo's width, so titles stay aligned down
            a mixed list, and holds the bare category glyph level with the
            title's first line: no tile, tint, border or corner. The glyph is
            centered in the slot. Left-aligned it sat far from the title and
            read as a missing image. */}
        <div
          ref={photoAnchorRef}
          data-place-row-media={photo ? "photo" : "glyph"}
          className={`pointer-events-none relative z-10 shrink-0 ${photo ? "self-center" : "flex justify-center self-start"}`}
          style={photo ? undefined : { width: photoWidth }}
        >
          {photo ? (
            <PlaceCardPhoto source={photo} onResult={onPhotoResult} width={photoWidth} frame={compactMedia ? "compact-row" : "row"} deferGoogleBytes={lazyPhoto} />
          ) : (
            <span data-place-row-glyph className="inline-flex h-6 w-6 items-center justify-center" aria-hidden>
              <CategoryShapeGlyph slug={place.category} size="md" />
            </span>
          )}
        </div>
        <div className="pointer-events-none relative z-10 flex min-w-0 flex-1 flex-col justify-center">
          <div className="flex items-start gap-2">
            <h3
              className={`line-clamp-2 min-w-0 flex-1 font-semibold leading-[1.3] tracking-tight ${compact ? "text-body" : "text-lead"}`}
              style={{ color: "var(--app-ink)" }}
            >
              {place.name}
            </h3>
            {showSource && <SourceBadge place={place} size="sm" />}
            {place.distance_m !== undefined && !hoursInMeta && (
              <span className="ml-auto mt-[2px] shrink-0 whitespace-nowrap text-small font-medium tabular-nums" style={{ color: "var(--app-ink-2)" }}>
                {formatDistance(place.distance_m)}
              </span>
            )}
          </div>
          {hoursInMeta ? (
            <p data-place-row-meta className="mt-0.5 text-small leading-snug [text-wrap:pretty]" style={{ color: "var(--app-ink-3)" }}>
              {/* Distance leads the meta line here, so a long name keeps the
                  full width beside the media slot on a 320px phone. */}
              {place.distance_m !== undefined && (
                <><span data-place-distance className="font-medium tabular-nums" style={{ color: "var(--app-ink-2)" }}>{formatDistance(place.distance_m)}</span> · </>
              )}
              {cat?.name ?? place.category}
              {rowTown && <> · {rowTown}</>}
              {/* These rows hide reason chips, so the dog-friendly signal the
                  paw carries elsewhere joins the muted line as words. */}
              {(place.tags ?? []).includes("dog-friendly") && <> · <span data-place-row-dog-friendly>Dog-friendly</span></>}
              {rowHoursUnknown && <> · <span data-place-row-hours-unknown>Hours not confirmed</span></>}
            </p>
          ) : <p className="mt-0.5 flex items-center gap-1 text-small leading-snug" style={{ color: "var(--app-ink-2)" }}>
            {showPaw && (
              <PawPrint
                className="h-3 w-3 shrink-0"
                strokeWidth={2.25}
                style={{ color: "var(--app-forest-text)" }}
                aria-label="Dog-friendly"
              />
            )}
            <span className="truncate">
              {cat?.name ?? place.category}
              {kf && <> · {kf}</>}
            </span>
          </p>}
          {place.market_day && (
            <p className="mt-0.5 truncate text-meta font-medium" style={{ color: "var(--app-brand-text)" }}>
              {place.market_day}{place.market_hours ? ` · ${place.market_hours}` : ""}
            </p>
          )}
          {!compact && (
            hoursInMeta ? (
              (!rowHoursUnknown || rowRated || place.price_band) ? rowFacts : null
            ) : rowReasons.length > 0 ? (
              <div className="mt-1">
                <ReasonLabels reasons={rowReasons} tag={rowTag} />
                {statusByReasons}
              </div>
            ) : rowFacts
          )}
        </div>
        <div className="relative z-10 self-start">
          <SaveButton refType="place" refId={place.slug} label={`Save ${actionName}`} />
        </div>
      </div>
      {/* The credit sits under the row's facts without a second hairline;
          the row's own bottom rule closes it. */}
      <div className="relative z-10 [&_.place-card-photo-credit]:border-t-0 [&_.place-card-photo-credit]:px-0">
        <PlaceCardPhotoCredit source={photo} loaded={photoLoaded} />
      </div>
    </Surface>
  );
}

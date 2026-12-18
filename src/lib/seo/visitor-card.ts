import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { EVENT_BY_SLUG, type Event } from "@/data/events";
import { isPublicEvent } from "@/lib/events/classify";
import { REVIEWED_EVENT_VENUE_ALIASES } from "@/lib/events/venue-resolver";
import { publicPlaceBySlug } from "@/lib/loaders/places";
import { currentSeason } from "@/lib/aerial";
import { getOwnedPlacePhoto } from "@/lib/owned-place-photos";
import { eventVenuePhotoSlug } from "@/components/event/eventVisuals";
import { eventDisplayTitle } from "@/lib/events/display-title";
import { eventAttendanceLabel, isOnlineOnlyEvent } from "@/lib/events/attendance";
import { eventHasMultipleSites } from "@/lib/events/detail-destinations";
import { shareWhen } from "@/lib/events/share-text";
import { statusLabel } from "@/lib/event-status";
import { isSoldOut } from "@/lib/events/ticket-status";
import { publicStopKeys } from "./outing-card";

type CardPhoto = { src: string; label: string; position: string };
export type VisitorCard = { title: string; detail: string; label: string; photo?: CardPhoto; stops?: string[] };

function ownedPhoto(slug: string | undefined, date: Date): CardPhoto | undefined {
  if (!slug) return;
  const place = publicPlaceBySlug(slug);
  if (place?.slug !== slug) return;
  const photo = getOwnedPlacePhoto(slug);
  if (!photo || photo.referenceContext || !Number.isFinite(date.getTime())) return;
  if (!photo.src.startsWith("/images/places/") &&
      !photo.src.startsWith("/images/seasons/" + currentSeason(date) + "/")) return;
  return { src: photo.src, label: place.name, position: photo.objectPosition ?? "center" };
}

function photoForEvent(event: Event): CardPhoto | undefined {
  // This approved photo shows the midway at the Fair. Other events at the
  // same address and ordinary visits to the grounds cannot borrow it.
  if (event === EVENT_BY_SLUG["great-frederick-fair-2026"]) {
    const fair = getOwnedPlacePhoto(REVIEWED_EVENT_VENUE_ALIASES.frederickfairgrounds);
    if (fair && !fair.referenceContext && fair.src.startsWith("/images/fair/")) {
      return { src: fair.src, label: event.venue_name, position: fair.objectPosition ?? "center" };
    }
  }
  return ownedPhoto(eventVenuePhotoSlug(event), new Date(event.starts_at));
}

export function eventCardData(event: Event): VisitorCard {
  const state = statusLabel(event.status ?? "scheduled") || (isSoldOut(event) ? "Sold out" : "");
  const detail = !isOnlineOnlyEvent(event) && eventHasMultipleSites(event)
    ? "Multiple locations" : eventAttendanceLabel(event);
  return {
    title: eventDisplayTitle(event),
    label: [state, shareWhen(event)].filter(Boolean).join(" · "),
    detail,
    photo: photoForEvent(event),
  };
}

export async function outingCardData(
  params: URLSearchParams,
  lookup: (slug: string) => Promise<Event | undefined>,
  now = new Date(),
): Promise<VisitorCard | null> {
  const keys = publicStopKeys(params);
  if (!keys) return null;
  const stops: string[] = [];
  let photo: CardPhoto | undefined;
  for (const key of keys) {
    const slug = key.slice(2);
    if (key.startsWith("e.")) {
      const event = await lookup(slug);
      if (!event || event.slug !== slug || !isPublicEvent(event) ||
          isSoldOut(event) || isOnlineOnlyEvent(event) || eventHasMultipleSites(event)) return null;
      stops.push(eventDisplayTitle(event));
      photo ??= photoForEvent(event);
    } else {
      const place = publicPlaceBySlug(slug);
      if (!place || place.slug !== slug) return null;
      stops.push(place.name);
      photo ??= ownedPhoto(slug, now);
    }
  }
  return {
    title: "A Frederick County outing",
    label: stops.length === 1 ? "1 stop" : `${stops.length} stops`,
    detail: "", stops, photo,
  };
}

// Only registry paths enter this loader. Re-encode without camera metadata.
// A missing or corrupt photo leaves the card, title and dates usable.
export async function visitorPhoto(photo: CardPhoto | undefined, story: boolean) {
  if (!photo || !/^\/images\/(?:places|fair|seasons\/(?:winter|spring|summer|fall))\/[\w -]+\.jpg$/.test(photo.src)) return null;
  try {
    const file = await readFile(join(process.cwd(), "public", photo.src));
    const image = await sharp(file).rotate().resize(story ? 1080 : 540, story ? 900 : 630, {
      position: photo.position,
    }).jpeg({ quality: 84 }).toBuffer();
    return { image: "data:image/jpeg;base64," + image.toString("base64"), caption: photo.label };
  } catch {
    return null;
  }
}

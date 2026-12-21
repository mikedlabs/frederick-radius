import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ArrowUpRight, ChevronRight, ChevronDown, MapPin, SlidersHorizontal } from "lucide-react";
import EventLookupRecovery from "@/components/event/EventLookupRecovery";
import EventVenuePhoto from "@/components/event/EventVenuePhoto";
import { reviewedEventVenuePhoto } from "@/components/event/eventVisuals";
import ShareButton from "@/components/place/ShareButton";
import { isJojosWineSpecial } from "@/data/jojos-wine-special";
import { withBrowseReturnTo } from "@/lib/browse-return";
import { eventBeforeShowLink } from "@/lib/events/detail-destinations";
import { eventDisplayTitle } from "@/lib/events/display-title";
import { noticeForEvent } from "@/lib/events/notices";
import { isResolvableEventSlug } from "@/lib/events/resolvable-event-slug";
import { formatEventDate, formatEventTime } from "@/lib/format/eventTime";
import { isValidCoord, type LngLat } from "@/lib/geo";
import { isOperationalEventResolutionError, resolveEventPageBySlug } from "@/lib/loaders/eventResolver";
import { clientPlaceBySlug } from "@/lib/loaders/places-client";
import { BEFORE_SHOW_LIMITS, buildWalkingDinner, beforeShowEventEligibility, buildBeforeShowPlan, type BeforeShowOption } from "@/lib/plan/before-show";
import { todaySavedPlacePhotoPlan } from "@/lib/today/saved-place-photo";
import { easternDayKey } from "@/lib/tz";
import { eventArrivalDeadline } from "@/lib/events/decision-verification";
import { eventTravel } from "@/lib/events/event-travel";
import { isSoldOut } from "@/lib/events/ticket-status";
import ParkOnce from "./ParkOnce";
import DiningPhoto from "./DiningPhoto";
import { readTiming, type PlanQuery } from "./timing-query";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Dinner before the show",
  robots: { index: false },
};

function MealOption({ option, destination, venueName, showDate, returnTo }: {
  option: BeforeShowOption; destination: LngLat; venueName: string; showDate: string; returnTo: string;
}) {
  const place = clientPlaceBySlug(option.slug);
  const params = place && isValidCoord(place.geom) && isValidCoord(destination)
    ? new URLSearchParams({
      api: "1", origin: `${place.geom.lat},${place.geom.lng}`,
      destination: `${destination.lat},${destination.lng}`,
      travelmode: option.travel.mode === "walk" ? "walking" : "driving",
    }) : null;
  const photo = todaySavedPlacePhotoPlan(option.slug);
  const time = (iso: string) => {
    const day = easternDayKey(new Date(iso));
    return <time dateTime={iso}>{day !== showDate ? `${formatEventDate(iso)}, ` : ""}{formatEventTime(iso)}</time>;
  };
  return <article className={styles.option} data-before-show-option={option.slug}>
    {photo.sources.length > 0 && <DiningPhoto plan={photo} />}
    <h3><Link className={styles.placeLink} prefetch={false}
      href={withBrowseReturnTo(`/places/${encodeURIComponent(option.slug)}`, returnTo)}>
      {option.name}<ChevronRight aria-hidden /></Link></h3>
    {option.address && <p className={styles.address}>{option.address}</p>}
    <p className={styles.timeline}>
      <span>Dine {time(option.mealStartsAt)}</span><span>Leave {time(option.departBy)}</span><span>Arrive {time(option.arriveAt)}</span>
    </p>
    <p className={styles.leg}>The {option.travel.mode} to {venueName} takes about {option.travel.minutes} minutes.</p>
    <div className={styles.optionActions}>
      {params && <a href={`https://www.google.com/maps/dir/?${params}`} target="_blank" rel="noopener noreferrer"
        aria-label={`Directions from ${option.name} to ${venueName} on Google Maps`}>View route <ArrowUpRight aria-hidden /></a>}
      {option.hoursSourceUrl
        ? <a href={option.hoursSourceUrl} target="_blank" rel="noopener noreferrer"
          aria-label={`Published hours for ${option.name}, checked ${formatEventDate(option.hoursObservedAt)}`}>
          Hours checked {formatEventDate(option.hoursObservedAt)} <ArrowUpRight aria-hidden />
        </a>
        : <span className={styles.note}>Hours checked {formatEventDate(option.hoursObservedAt)}</span>}
    </div>
  </article>;
}

function MinuteField({ name, label, value, presets, min, max }: {
  name: string; label: string; value: number; presets: number[]; min: number; max: number;
}) {
  const options = Array.from(new Set([...presets, value])).filter(n => n >= min && n <= max).sort((a, b) => a - b);
  return <label className={styles.field}><span>{label}</span>
    <select name={name} defaultValue={value}>
      {options.map(n => <option key={n} value={n}>{n} min</option>)}
    </select>
  </label>;
}

export default async function BeforeShowPage({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<PlanQuery>;
}) {
  const { slug } = await params;
  if (!isResolvableEventSlug(slug)) notFound();
  const settings = readTiming(await searchParams);
  let resolution;
  try {
    resolution = await resolveEventPageBySlug(slug);
  } catch (error) {
    if (isOperationalEventResolutionError(error)) return <EventLookupRecovery />;
    throw error;
  }
  if (!resolution) notFound();
  const { event: resolved } = resolution;
  const path = eventBeforeShowLink(resolved.slug);
  const shareHref = `${path}?${settings.params}`;
  const plannerHref = withBrowseReturnTo(shareHref, settings.returnTo);
  if (slug !== resolved.slug && resolution.kind !== "seed") {
    // A bad setting cannot become a valid plan through a legacy slug redirect.
    const target = settings.valid ? shareHref : `/events/${resolved.slug}`;
    redirect(withBrowseReturnTo(target, settings.returnTo));
  }
  const eventHref = withBrowseReturnTo(`/events/${resolved.slug}`, settings.returnTo);
  const now = new Date();
  const notice = noticeForEvent(resolved.slug, now);
  const event = notice && notice.status !== "advisory" ? { ...resolved, status: notice.status } : resolved;
  const venue = event.venue_place_slug ? clientPlaceBySlug(event.venue_place_slug, now) ?? null : null;
  const context = { now, venue };
  if (isJojosWineSpecial(event) || !beforeShowEventEligibility(event, context).eligible) redirect(eventHref);
  const garage = settings.valid && venue ? eventTravel(event, venue, now)?.garage : null;
  const full = settings.valid ? buildBeforeShowPlan(event, settings.inputs, { ...context, allOptions: Boolean(garage) }) : null;
  const plan = full && { ...full, options: full.options.slice(0, 2) };
  const { mealMinutes, arrivalBufferMinutes, delayMinutes, earliestAt } = settings.inputs;
  const visual = reviewedEventVenuePhoto(venue?.slug);
  const venueName = venue?.name || event.venue_name || event.address;
  const destination = venue && isValidCoord(venue.geom) ? venue.geom : event.geom;
  const title = eventDisplayTitle(event);
  const walking = garage && full?.targetArrivalAt ? buildWalkingDinner(event, settings.inputs, context, destination, full) : null;
  const earliestBase = earliestAt && Date.parse(earliestAt) > now.getTime() ? earliestAt : null;
  return <article className={styles.page} data-before-show>
    <nav className={styles.nav} aria-label="Event plan">
      <Link prefetch={false} href={eventHref}><ArrowLeft aria-hidden />Back to event</Link>
      {settings.valid && <ShareButton title={`Dinner before ${title}`} url={shareHref} className={styles.share} />}
    </nav>
    <div className={walking ? styles.split : undefined}>
    <header className={styles.header}>
      {visual && <EventVenuePhoto visual={visual} compact priority className={styles.cover} />}
      <div className={styles.summary}>
        <p className={styles.date}><time dateTime={event.starts_at}>{formatEventDate(event.starts_at)} · {formatEventTime(event.starts_at)}</time></p>
        <h1>{!walking && "Dinner before "}<span>{title}</span></h1>
        {isSoldOut(event) && <p className={styles.date}>Sold out · For ticket holders</p>}
        <p className={styles.venue}><MapPin aria-hidden />{venueName}</p>
      </div>
    </header>
    <div className={styles.body}>
    {notice?.status === "advisory" && <p className={styles.notice}>{notice.headline} <Link href={eventHref}>Event details</Link></p>}
    {walking && garage && plan?.targetArrivalAt && <ParkOnce until={eventArrivalDeadline(event, now)} key={plannerHref} initialGarage={garage.slug}
      walking={walking} destination={destination} venue={venueName} show={event.starts_at} title={title}
      target={plan.targetArrivalAt} meal={mealMinutes} now={now.getTime()} returnTo={plannerHref} />}
    <details className={styles.settings} open={!walking && plan?.status !== "ready"}>
      <summary><SlidersHorizontal aria-hidden /><strong>Adjust timing</strong>
        <span>{mealMinutes} min meal · {arrivalBufferMinutes} min early{delayMinutes > 0 && ` · ${delayMinutes} min delay`}</span><ChevronDown aria-hidden /></summary>
      <Form prefetch={false} action={path} className={styles.form}>
        <MinuteField name="meal" label="Time for dinner" value={mealMinutes} presets={[15, 30, 45, 60, 75, 90, 120]} {...BEFORE_SHOW_LIMITS.mealMinutes} />
        <MinuteField name="margin" label="Arrive early by" value={arrivalBufferMinutes} presets={[0, 5, 10, 15, 20, 30, 45, 60]} {...BEFORE_SHOW_LIMITS.arrivalBufferMinutes} />
        <MinuteField name="delay" label={earliestBase ? "Delay dinner by" : "Ready to eat in"} value={delayMinutes}
          presets={[0, 15, 30, 45, 60, 90, 120, 180]} {...BEFORE_SHOW_LIMITS.delayMinutes} />
        {earliestAt && <input type="hidden" name="earliestAt" value={earliestAt} />}
        {settings.returnTo && <input type="hidden" name="returnTo" value={settings.returnTo} />}
        <button type="submit">Update options</button>
      </Form>
      {earliestBase && <p className={styles.note}>Your earliest dinner time is {formatEventDate(earliestBase)} at {formatEventTime(earliestBase)}, before any added delay.</p>}
    </details>
    </div>
    </div>
    <details className={styles.alternate} open={!walking}>
    <summary hidden={!walking}>Starting at the restaurant instead?</summary>
    {plan?.status === "ready" ? <section aria-label="Dinner options">
      <div className={styles.resultsHead}>
        <h2>{plan.options.length === 1 ? "One dinner option" : "Dinner options"}</h2>
        {plan.targetArrivalAt && <p>Arrive by <time dateTime={plan.targetArrivalAt}>{formatEventTime(plan.targetArrivalAt)}</time></p>}
      </div>
      <div className={styles.options}>
        {plan.options.map(option => <MealOption key={option.slug} option={option} venueName={venueName}
          destination={destination} returnTo={plannerHref} showDate={easternDayKey(new Date(event.starts_at))} />)}
      </div>
      <p className={styles.note}>Plans use published opening hours and estimated travel times. Check kitchen hours for a late dinner and allow time for seating.</p>
    </section> : <section className={styles.empty} aria-label="Dinner options">
      <h2>{settings.valid ? "No dinner option fits" : "Check the timing"}</h2>
      <p>{plan?.reason ?? "A timing value in this link is invalid. Choose your timing above and update the options."}</p>
    </section>}
    </details>
  </article>;
}

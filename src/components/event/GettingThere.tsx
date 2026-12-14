"use client";

import type { ReactNode } from "react";
import { tripDirections as directions } from "@/lib/map/tripDirections";
import ParkedGarage, { ParkHere } from "@/components/parking/ParkedGarage";
import { useParkedGarage } from "@/hooks/useParkedGarage";
import Link from "next/link";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import type { EventTravel } from "@/lib/events/event-travel";
import type { LngLat } from "@/lib/geo";
import { MARC_HOLIDAY_URL } from "@/lib/transit-service-calendar";
import styles from "./GettingThere.module.css";

const COUNTY_SCHEDULES = "https://www.frederickcountymd.gov/207/Transit-Routes-Schedule-Information";

function Out({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}<ArrowUpRight size={15} aria-hidden /></a>;
}

function Fold({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details onToggle={event => {
      // Keep the opened action above the fixed event bar, including on a short cover screen.
      const panel = event.currentTarget;
      if (panel.open) panel.scrollIntoView?.({ block: "nearest", behavior: "instant" });
    }}>
      <summary><span>{label}</span><ChevronDown size={18} aria-hidden /></summary>
      <div className={styles.more}>{children}</div>
    </details>
  );
}

type Bus = NonNullable<EventTravel["bus"]>;

function Notice({ notice }: { notice: NonNullable<Bus["outbound"]> }) {
  return <div className={styles.notice}><p>{notice.text}</p><Out href={notice.url}>County bulletin</Out></div>;
}

function BusTrip({ bus, point }: { bus: Bus; point: LngLat }) {
  return (
    <>
      {bus.outbound && <Notice notice={bus.outbound} />}
      {bus.outbound?.kind !== "cancelled" && (
        <>
          <Link className={styles.stop} prefetch={false} href={`/transit?stop=${encodeURIComponent(bus.id)}#my-stop-heading`}>
            <strong>{bus.name} · Stop&nbsp;{bus.id}</strong>
            {bus.location && <span>{bus.location}</span>}
          </Link>
          {bus.routes.length > 0 && <p>{bus.routes.length === 1 ? "Route" : "Routes"} {bus.routes.join(", ")}</p>}
          <p>The stop is {bus.distance} from the venue in a straight line. Check the direction and schedule for your date.</p>
          <div className={styles.actions}>
            <Out href={directions("transit", undefined, point)}>Plan bus trip</Out>
            <Out href={COUNTY_SCHEDULES}>Bus schedules</Out>
          </div>
        </>
      )}
      {bus.returning && bus.returning.text !== bus.outbound?.text && <Notice notice={bus.returning} />}
      {bus.returning?.kind !== "cancelled" && (
        <>
          <p>Check the last bus. Enter your address and departure time in Google Maps.</p>
          <Out href={directions("transit", point)}>Plan bus ride home</Out>
        </>
      )}
    </>
  );
}

export default function GettingThere({ travel }: { travel: EventTravel }) {
  const { garage, note, point, bus, rail, endLabel } = travel;
  const parked = useParkedGarage();
  const active = garage && parked;
  const transitLabel = bus && rail ? "Bus and train" : bus ? "By bus" : "By train";
  const railNotice = rail?.outbound || rail?.returning;
  const serviceChange = bus?.outbound || bus?.returning || railNotice;
  return (
    <section aria-label="Getting there" className={styles.trip}>
      <h2>Getting there</h2>
      {active ? (
        <ParkedGarage venue={travel.walkUntil ? { point, until: travel.walkUntil } : undefined} />
      ) : (
        <div className={styles.actions}>
          <Out href={directions("walking", undefined, point)}>Walk to venue</Out>
          <Out href={directions("driving", undefined, garage?.geom ?? point)}>
            {garage ? "Drive to garage" : "Drive to venue"}
          </Out>
        </div>
      )}
      {note && (
        <>
          <strong>Venue parking</strong>
          <p>{note.text}</p>
          <div className={styles.actions}>
            {note.url && <Out href={note.url}>Parking source</Out>}
            {note.checked && <span>Checked {note.checked}</span>}
          </div>
        </>
      )}
      {garage && !active && (
        <>
          <strong>{garage.name}</strong>
          <p>{garage.address}</p>
          <p>It’s {garage.distance} from the venue in a straight line. Spaces aren’t guaranteed.</p>
          <div className={styles.actions}>
            <ParkHere slug={garage.slug} />
            <Out href={directions("walking", garage.geom, point)}>Walk from garage to venue</Out>
          </div>
        </>
      )}
      <Fold label={active ? "Garage rates and details" : garage ? "Getting home and garage rates" : "Getting home"}>
        {endLabel && <p>Event ends {endLabel}.</p>}
        {garage ? (
          <>
            {!active && <Out href={directions("walking", point, garage.geom)}>Walk back to {garage.name}</Out>}
            <p>{garage.rates}</p>
            <div className={styles.actions}>
              <Link prefetch={false} href={`/places/${active?.garage.slug ?? garage.slug}`}>Garage details</Link>
              <Link prefetch={false} href="/parking">All garages</Link>
            </div>
          </>
        ) : (
          <><p>Enter your address in Google Maps.</p><Out href={directions(null, point)}>Plan a ride home</Out></>
        )}
      </Fold>
      {(bus || rail) && (
        <Fold label={serviceChange ? `${transitLabel} · Service change` : transitLabel}>
          {bus && <BusTrip bus={bus} point={point} />}
          {rail && (
            <>
              <strong>{rail.name} MARC</strong>
              <p>The station is {rail.distanceLabel} from the venue in a straight line. Check trains in both directions for your date.</p>
              {rail.outbound && <p>{rail.outbound.notice}</p>}
              {rail.returning && <p>{rail.returning.notice}</p>}
              {railNotice ? <Out href={MARC_HOLIDAY_URL}>MARC holiday schedule</Out> :
                <Link prefetch={false} href="/transit">Check train schedules</Link>}
            </>
          )}
        </Fold>
      )}
    </section>
  );
}

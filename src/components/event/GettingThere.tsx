"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, BusFront, ChevronDown, SquareParking, TrainFront } from "lucide-react";
import type { EventTravel } from "@/lib/events/event-travel";
import type { LngLat } from "@/lib/geo";
import { MARC_HOLIDAY_URL } from "@/lib/transit-service-calendar";
import styles from "./GettingThere.module.css";

const COUNTY_SCHEDULES = "https://www.frederickcountymd.gov/207/Transit-Routes-Schedule-Information";

// The only coordinates we send on a tap are public, fixed locations.
// Maps asks for the other end of the trip. Radius never needs a home address.
function directions(mode: "driving" | "walking" | "transit" | null, from?: LngLat, to?: LngLat) {
  const params = new URLSearchParams({
    api: "1",
    ...(mode && { travelmode: mode }),
    ...(from && { origin: `${from.lat},${from.lng}` }),
    ...(to && { destination: `${to.lat},${to.lng}` }),
  });
  return `https://www.google.com/maps/dir/?${params}`;
}

function Out({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}<ArrowUpRight size={15} aria-hidden /></a>;
}

function Fold({ label, children }: { label: ReactNode; children: ReactNode }) {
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
          <ol className={styles.legs}>
            <li>
              <Link className={styles.stop} prefetch={false} href={`/transit?stop=${encodeURIComponent(bus.id)}#my-stop-heading`}>
                <strong>{bus.name} · Stop&nbsp;{bus.id}</strong>
                {bus.location && <span>{bus.location}</span>}
              </Link>
              {bus.routes.length > 0 && <p>{bus.routes.length === 1 ? "Route" : "Routes"} {bus.routes.join(", ")}</p>}
            </li>
            <li>
              <strong>Check the direction and date</strong>
              <p>The stop is {bus.distance} from the venue in a straight line.</p>
            </li>
          </ol>
          <div className={styles.actions}>
            <Out href={directions("transit", undefined, point)}>Plan bus trip</Out>
            <Out href={COUNTY_SCHEDULES}>Bus schedules</Out>
          </div>
        </>
      )}
    </>
  );
}

function Parking({ travel }: { travel: EventTravel }) {
  const { garage, note, point } = travel;
  return (
    <>
      {note && (
        <div className={styles.note}>
          <strong>Venue parking</strong>
          <p>{note.text}</p>
          <div className={styles.actions}>
            {note.url && <Out href={note.url}>Parking source</Out>}
            {note.checked && <span>Checked {note.checked}</span>}
          </div>
        </div>
      )}
      {garage && (
        <>
          <ol className={styles.legs}>
            <li>
              <strong>{garage.name}</strong>
              <p>{garage.address}</p>
            </li>
            <li>
              <strong>Walk to the venue</strong>
              <p>It’s {garage.distance} in a straight line. Spaces aren’t guaranteed.</p>
            </li>
          </ol>
          <div className={styles.actions}>
            <Out href={directions("driving", undefined, garage.geom)}>Drive to garage</Out>
            <Out href={directions("walking", garage.geom, point)}>Walking route</Out>
          </div>
        </>
      )}
    </>
  );
}

export default function GettingThere({ travel }: { travel: EventTravel }) {
  const { garage, note, point, bus, rail, endLabel } = travel;
  const parking = Boolean(garage || note);
  const [preferBus, setPreferBus] = useState(false);
  const byBus = bus !== null && (!parking || preferBus);
  const returnNotice = byBus ? bus.returning : null;
  const railNotice = rail?.outbound || rail?.returning;
  return (
    <section aria-label="Getting there" className={styles.trip}>
      <div className={styles.top}>
        <h2>Getting there</h2>
        {parking && bus && (
          <div role="group" aria-label="Travel options" className={styles.switcher}>
            <button type="button" aria-pressed={!byBus} onClick={() => setPreferBus(false)}>
              <SquareParking size={18} aria-hidden />Parking
            </button>
            <button type="button" aria-pressed={byBus} onClick={() => setPreferBus(true)}>
              <BusFront size={18} aria-hidden />By bus
            </button>
          </div>
        )}
      </div>
      {byBus ? <BusTrip bus={bus} point={point} /> : parking && <Parking travel={travel} />}
      {!byBus && bus?.outbound && <Notice notice={bus.outbound} />}
      <Fold label={returnNotice?.kind === "cancelled" ? "Getting home · No return bus" : "Getting home"}>
        {endLabel && <p>Event ends {endLabel}.</p>}
        {byBus && returnNotice && returnNotice.text !== bus.outbound?.text && <Notice notice={returnNotice} />}
        {byBus && returnNotice?.kind !== "cancelled" ? (
          <>
            <p>Check the last bus. Enter your address and departure time in Google Maps.</p>
            <Out href={directions("transit", point)}>Plan bus ride home</Out>
          </>
        ) : !byBus && garage ? (
          <Out href={directions("walking", point, garage.geom)}>Walk back to {garage.name}</Out>
        ) : (
          <><p>Enter your address in Google Maps.</p><Out href={directions(null, point)}>Plan a ride home</Out></>
        )}
      </Fold>
      {!byBus && garage && (
        <Fold label="Garage rates">
          <p>{garage.rates}</p>
          <div className={styles.actions}>
            <Link prefetch={false} href={`/places/${garage.slug}`}>Garage details</Link>
            <Link prefetch={false} href="/parking">All garages</Link>
          </div>
        </Fold>
      )}
      {rail && (
        <Fold label={<><TrainFront size={17} aria-hidden />{rail.name} MARC{railNotice ? " · Service change" : ""}</>}>
          <p>{rail.distanceLabel} from the venue in a straight line. Check trains in both directions for your date.</p>
          {rail.outbound && <p>{rail.outbound.notice}</p>}
          {rail.returning && <p>{rail.returning.notice}</p>}
          {railNotice ? <Out href={MARC_HOLIDAY_URL}>MARC holiday schedule</Out> :
            <Link prefetch={false} href="/transit">Check train schedules</Link>}
        </Fold>
      )}
    </section>
  );
}

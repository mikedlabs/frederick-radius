"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, CarFront } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { changeParking, cityGarage, useParkedGarage } from "@/hooks/useParkedGarage";
import { useMounted } from "@/hooks/useSaved";
import type { LngLat } from "@/lib/geo";
import { tripDirections } from "@/lib/map/tripDirections";

const until = new Intl.DateTimeFormat("en-US", {
  weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/New_York",
});
const buttonSize = "h-auto min-h-11 max-w-full whitespace-normal px-3 py-1 text-sm";

export function ParkHere({ slug }: { slug: string }) {
  const parked = useParkedGarage();
  const ready = useMounted();
  const garage = cityGarage(slug);
  if (!garage) return null;
  if (parked?.garage.slug === slug) return <ParkedGarage />;
  return (
    <Button variant="secondary" className={buttonSize} disabled={!ready} aria-label={`I parked here at ${garage.name}`}
      onClick={() => changeParking(slug)}>
      I parked here
    </Button>
  );
}

type WalkTarget = { point: LngLat; until: number; name?: string };

// An event can end while a sheet is open. Only its outbound walk expires.
// The return link always asks Maps to supply the visitor’s starting point.
function WalkToVenue({ origin, venue }: { origin: LngLat; venue: WalkTarget }) {
  const [available, setAvailable] = useState(() => Date.now() < venue.until);
  useEffect(() => {
    let timer: number | undefined;
    function check() {
      window.clearTimeout(timer);
      const left = venue.until - Date.now();
      setAvailable(left > 0);
      if (left > 0) timer = window.setTimeout(check, Math.min(left, 2_147_483_647));
    }
    check();
    window.addEventListener("pageshow", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pageshow", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [venue.until]);
  if (!available) return null;
  return (
    <a href={tripDirections("walking", origin, venue.point)} target="_blank" rel="noopener noreferrer"
      className="inline-flex min-h-11 max-w-full items-center gap-1 font-semibold underline underline-offset-4">
      Walk to {venue.name || "venue"} <ArrowUpRight size={15} className="shrink-0" aria-hidden />
    </a>
  );
}

export default function ParkedGarage({ venue }: { venue?: WalkTarget | null }) {
  const parked = useParkedGarage();
  if (!parked) return null;
  const { garage, expiresAt } = parked;
  return (
    <section aria-label="Parked here" data-parked-garage className="min-w-0 py-2 text-sm leading-snug [overflow-wrap:anywhere]">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="mb-1 flex items-center gap-1.5 font-medium text-[var(--app-ink-2)]">
            <CarFront size={17} className="shrink-0" aria-hidden /> Parked here
          </div>
          <div className="text-base font-semibold text-[var(--app-ink)]">{garage.name}</div>
          <p className="text-[var(--app-ink-2)]">{garage.address}</p>
        </div>
        <Button variant="quiet" className={buttonSize} aria-label={`Clear parking at ${garage.name}`}
          onClick={() => changeParking(null)}>Clear</Button>
      </div>
      <div className="flex flex-wrap gap-x-5 text-[var(--app-link)]">
        {venue && <WalkToVenue key={venue.until} origin={garage.geom} venue={venue} />}
        <a href={tripDirections("walking", undefined, garage.geom)} target="_blank" rel="noopener noreferrer"
          className="inline-flex min-h-11 max-w-full items-center gap-1 font-semibold underline underline-offset-4">
          Walk back <ArrowUpRight size={15} className="shrink-0" aria-hidden />
        </a>
      </div>
      <p className="text-[var(--app-ink-2)]">This reminder will expire {until.format(expiresAt)} ET.</p>
    </section>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, CarFront, Footprints } from "lucide-react";
import { cityGarage, useParkedGarage } from "@/hooks/useParkedGarage";
import { ParkHere } from "@/components/parking/ParkedGarage";
import { formatEventDate, formatEventTime } from "@/lib/format/eventTime";
import { easternDayKey } from "@/lib/tz";
import { withBrowseReturnTo } from "@/lib/browse-return";
import { tripDirections } from "@/lib/map/tripDirections";
import type { LngLat } from "@/lib/geo";
import { parkingChoices, parkingPlan, type Walking } from "./park-timing";
import styles from "./page.module.css";

type Props = {
  personal?: boolean; until?: number | null; walking: Walking; initialGarage: string; destination: LngLat; venue: string; show: string;
  title: string; target: string; meal: number; now: number; returnTo: string;
};

function Directions({ from, to, children }: { from?: LngLat; to: LngLat; children: string }) {
  return <a href={tripDirections("walking", from, to)} target="_blank" rel="noopener noreferrer">
    {children}<ArrowUpRight aria-hidden />
  </a>;
}

export default function ParkOnce({ personal, until, walking, initialGarage, destination, venue, show, title, target, meal, now, returnTo }: Props) {
  const saved = useParkedGarage();
  const [selected, setSelected] = useState<string>();
  const [time, setTime] = useState<number>();
  const [clock, setClock] = useState(now);
  useEffect(() => {
    const tick = () => setClock(Date.now());
    const timer = window.setInterval(tick, 30_000);
    window.addEventListener("pageshow", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pageshow", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  const start = Date.parse(show);
  const deadline = Date.parse(target);
  const remembered = saved && saved.expiresAt > start && walking.garages.some(g => g.slug === saved.garage.slug)
    ? saved.garage.slug : initialGarage;
  const garage = cityGarage(selected ?? remembered);
  const choices = parkingChoices(deadline, clock);
  const parked = time !== undefined && time >= clock ? time : choices[0];
  const others = Array.from({ length: 37 }, (_, i) => deadline - (180 - i * 5) * 60000)
    .filter(t => t >= clock && !choices.includes(t));
  const route = garage && parkingPlan(walking, garage.slug, parked, deadline);
  if (!garage || !route) return null;
  const day = easternDayKey(new Date(start));
  function label(at: number) {
    const iso = new Date(at).toISOString();
    return (easternDayKey(new Date(at)) === day ? "" : formatEventDate(iso) + " ") + formatEventTime(iso);
  }
  const option = route.choice;
  const late = route.directArrival > deadline;
  const heading = option ? (option.minutes < meal ? "A quick bite could fit" : "Dinner fits")
    : late ? "You may arrive late" : "Go straight to the venue";
  const steps: [number, string][] = [[parked, garage.name]];
  if (option) {
    steps.push([Date.parse(option.mealStartsAt), option.name], [Date.parse(option.departBy), "Leave for the venue"]);
  }
  steps.push([option ? Date.parse(option.arriveAt) : route.directArrival, venue]);
  const download = () => {
    const lines = [title, formatEventDate(show) + " · " + formatEventTime(show) + " ET", "Estimated plan",
      ...steps.map(([at, stop]) => label(at) + " · " + stop), garage.address, option?.address,
      "Saved " + new Date().toISOString() + ". Check hours, tickets and parking before leaving."];
    const url = URL.createObjectURL(new Blob([lines.filter(Boolean).join("\n")], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "Frederick-Radius-outing.txt";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  if (until != null && clock >= until && clock < start) return <p>Check the event again before planning this visit.</p>;
  if (clock >= start) return <p>The scheduled start has passed. Check the event for updates.</p>;
  return <section className={styles.park} aria-label="Park Once" data-park-once>
    {!personal && <div className={styles.eyebrow}><CarFront aria-hidden /> Park Once</div>}
    <label className={styles.field}>
      <span>Where will you park?</span>
      <select value={garage.slug} onChange={e => setSelected(e.target.value)}>
        {walking.garages.map(g => <option key={g.slug} value={g.slug}>{cityGarage(g.slug)?.name}</option>)}
      </select>
    </label>
    <fieldset className={styles.times}>
      <legend>When will you be parked?</legend>
      <div>{choices.map(value => <button key={value} type="button" aria-pressed={parked === value}
        onClick={() => setTime(value)}>{label(value)}</button>)}</div>
      {others.length > 0 && <select aria-label="Other parking time" value={others.includes(parked) ? parked : ""}
        onChange={e => setTime(Number(e.target.value))}>
        <option value="" disabled>Other time</option>
        {others.map(t => <option key={t} value={t}>{label(t)}</option>)}
      </select>}
    </fieldset>
    <div aria-live="polite" aria-atomic="true">
      <h2>{heading}</h2>
      <p className={styles.leg}>{option
        ? option.minutes + " min to eat · about " + (option.walks[garage.slug] + option.travel.minutes) + " min walking"
        : "No verified meal fits this plan. Allow about " + route.direct + " min to walk."}</p>
      <ol className={styles.route}>{steps.map(([at, stop], index) => <li key={index}>
        <time dateTime={new Date(at).toISOString()}>{label(at)}</time>
        {index === 1 && option ? <Link prefetch={false} href={withBrowseReturnTo("/places/" + option.slug, returnTo)}>{stop}</Link> : <span>{stop}</span>}
      </li>)}</ol>
    </div>
    <div className={styles.links}>
      {option && <Directions from={garage.geom} to={option.point}>Walk to dinner</Directions>}
      <Directions from={option?.point ?? garage.geom} to={destination}>Walk to venue</Directions>
    </div>
    <details>
      <summary><Footprints aria-hidden />Garage &amp; return walk</summary>
      <p>{garage.name} · {garage.address}</p>
      <div className={styles.links}>
        <a href={tripDirections("driving", undefined, garage.geom)} target="_blank" rel="noopener noreferrer">Drive to garage <ArrowUpRight aria-hidden /></a>
        <Directions from={destination} to={garage.geom}>Walk back to garage</Directions>
      </div>
      {saved && saved.garage.slug !== garage.slug ? <p>Your car is saved at {saved.garage.name}.</p> : <ParkHere slug={garage.slug} />}
      <button type="button" onClick={download}>Download offline plan</button>
    </details>
    <details>
      <summary>How timing works</summary>
      {option && <p>Allow about {option.walks[garage.slug]} minutes to walk to dinner and {option.travel.minutes} minutes to reach the venue from there.</p>}
      <p>Aim for {label(deadline)}. Walks use straight-line estimates. Check the route and allow time for crossings. Parking and tables aren’t guaranteed.</p>
      {option && <p>Hours checked {formatEventDate(option.hoursObservedAt)}. Confirm kitchen service and seating before you go.</p>}
      {option?.hoursSourceUrl && <a href={option.hoursSourceUrl} target="_blank" rel="noopener noreferrer">Check restaurant hours <ArrowUpRight aria-hidden /></a>}
      <p>Directions open Google Maps with the selected stops. The parking time stays on this device.</p>
    </details>
  </section>;
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Car, ChevronDown, Clock3, Footprints } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { changeArrival, useArrivalPlan } from "@/hooks/useArrivalPlan";
import {
  arrivalClock, arrivalTiming, dinnerFits, departureLabel, matchesArrival, plannedShowtime, AFTER_DINNER_MINUTES, DEFAULT_AFTER_DINNER, DINNER_MINUTES, EARLY_MINUTES, PARK_MINUTES,
  TRAVEL_MINUTES, type ArrivalOptions, type ArrivalPlan, type ArrivalVenue,
} from "@/lib/plan/arrival";
import styles from "./ArrivalPlanner.module.css";

type Props = Pick<ArrivalPlan, "slug" | "start" | "title"> & { venue: ArrivalVenue; deadline: number; soldOut: boolean };
const defaults: ArrivalOptions = { mode: "drive", minutes: 20, dinner: false };

export default function ArrivalPlanner({ slug, start, title, venue, deadline, soldOut }: Props) {
  const { plan, status } = useArrivalPlan();
  const active = matchesArrival(plan, slug, start, venue.key) ? plan : null;
  const recheckVenue = plan?.slug === slug && plan.venue?.key !== venue.key;
  const [draft, setDraft] = useState<ArrivalOptions | null>(null);
  const [previous, setPrevious] = useState<ArrivalPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [now, setNow] = useState<number | null>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const editing = !!draft;
  const transfers = useMemo(() => editing ? AFTER_DINNER_MINUTES.filter(minutes => dinnerFits(start, minutes)) : [],
    [editing, start]);
  const options = draft ?? active ?? defaults;
  const { leave, arrival, parking } = arrivalTiming(start, options);
  const dinnerAt = leave + (options.minutes + parking) * 60_000;

  useEffect(() => {
    let timer: number;
    const sync = () => {
      window.clearTimeout(timer);
      const time = Date.now();
      setNow(time);
      const next = leave >= time ? Math.min(leave + 1, deadline) : deadline;
      if (next > time) timer = window.setTimeout(sync, Math.min(next - time, 2_147_483_647));
    };
    sync();
    window.addEventListener("pageshow", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pageshow", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [deadline, leave]);

  function edit() {
    setMessage("");
    setPrevious(plan);
    setDraft(draft ? null : active ?? defaults);
    setNow(Date.now());
  }

  async function save(remove = false) {
    if (!draft || busy) return;
    setBusy(true);
    const error = await changeArrival(previous, remove ? null : { ...draft, slug, start, title, venue }, deadline);
    setBusy(false);
    setNow(Date.now());
    setMessage(error ?? "");
    if (!error) {
      setDraft(null);
      requestAnimationFrame(() => toggle.current?.focus({ preventScroll: true }));
    }
  }

  if (now !== null && now >= deadline) {
    return (draft || active) && now < start
      ? <p role="status" id="arrival">Check the latest listing before you leave.</p> : null;
  }
  const replacing = previous && !matchesArrival(previous, slug, start, venue.key);
  const ready = status === "ready" && now !== null;
  return <div id="arrival" className={styles.root}>
    {plan?.slug === slug && plan.start !== start && <p className="py-2" role="status">
      Your plan was for {plannedShowtime(plan.start)}. The listing now shows {plannedShowtime(start)}.
    </p>}
    {recheckVenue && <p className="py-2" role="status">
      {plan?.venue && plan.venue.name !== venue.name
        ? `You planned for ${plan.venue.name}. Please check your travel time to ${venue.name}.`
        : `Please check your travel time to ${venue.name}.`}
    </p>}
    <button type="button" ref={toggle} className={styles.toggle} aria-expanded={!!draft}
      disabled={busy || !ready} onClick={edit}>
      <Clock3 aria-hidden size={19} />
      <span>{active && now !== null
        ? draft ? "Edit arrival plan" : departureLabel(start, active, now)
        : "Plan my arrival"}</span>
      <ChevronDown aria-hidden size={18} />
    </button>
    {draft && now !== null && <div className={styles.editor}>
      <div className={styles.mode} role="group" aria-label="Travel mode">
        {(["drive", "walk"] as const).map(mode => {
          const Icon = mode === "drive" ? Car : Footprints;
          return <Button key={mode} variant="secondary" aria-pressed={draft.mode === mode}
            disabled={busy} onClick={() => setDraft({ ...draft, mode })}>
            <Icon aria-hidden size={18} />{mode === "drive" ? "Drive" : "Walk"}
          </Button>;
        })}
      </div>
      <label className={styles.duration}>
        {draft.mode === "drive" ? "Drive" : "Walk"} {draft.dinner ? "to dinner" : "to venue"}
        <select value={draft.minutes} disabled={busy} onChange={e => setDraft({ ...draft, minutes: Number(e.target.value) })}>
          {TRAVEL_MINUTES.map(minutes => <option value={minutes} key={minutes}>{minutes} min</option>)}
        </select>
      </label>
      {(transfers.length > 0 || draft.dinner) && <label className={styles.dinner}>
        <input type="checkbox" checked={draft.dinner} disabled={busy}
          onChange={e => {
            const desired = draft.afterDinner ?? DEFAULT_AFTER_DINNER;
            const afterDinner = transfers.includes(desired) ? desired : transfers.find(m => m >= desired) ?? transfers.at(-1);
            setDraft({ ...draft, dinner: e.target.checked, afterDinner });
          }} />
        Dinner first (+{DINNER_MINUTES} min)
      </label>}
      {draft.dinner && <label className={styles.duration}>
        Dinner to venue
        <select value={draft.afterDinner ?? DEFAULT_AFTER_DINNER} disabled={busy}
          onChange={e => setDraft({ ...draft, afterDinner: Number(e.target.value) })}>
          {transfers.map(minutes => <option value={minutes} key={minutes}>{minutes} min</option>)}
        </select>
      </label>}
      <div className={styles.result} role="status" aria-atomic="true">
        {leave < now ? <strong>That departure time has passed.</strong> : <>
          <strong>{departureLabel(start, draft, now)}</strong>
          {draft.dinner && <span>Dinner at <time dateTime={new Date(dinnerAt).toISOString()}>{arrivalClock(dinnerAt)}</time></span>}
          <span>Arrive at <time dateTime={new Date(arrival).toISOString()}>{arrivalClock(arrival)}</time> · {EARLY_MINUTES} min early</span>
          {draft.mode === "drive" && <span>Includes {PARK_MINUTES} min to park and walk.</span>}
        </>}
      </div>
      {soldOut && <p>Sold out. Plan only if you have tickets.</p>}
      {replacing && <p>Replace your plan for <strong>{previous.title}</strong> ({plannedShowtime(previous.start)})?</p>}
      <div className={styles.actions}>
        <Button variant="primary" disabled={busy || !ready || leave < now || (draft.dinner && !dinnerFits(start, draft.afterDinner))} onClick={() => save()}>
          {replacing ? "Replace plan" : previous ? "Update plan" : "Save arrival plan"}
        </Button>
        {previous && !replacing && <Button variant="quiet" disabled={busy} onClick={() => save(true)}>Remove</Button>}
      </div>
    </div>}
    <div role="status">{status === "unavailable" ? "Can’t read plans on this device." : message}</div>
  </div>;
}

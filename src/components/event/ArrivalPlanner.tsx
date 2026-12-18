"use client";

import { useEffect, useRef, useState } from "react";
import { Car, ChevronDown, Clock3, Footprints } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { changeArrival, useArrivalPlan } from "@/hooks/useArrivalPlan";
import { formatEventTime } from "@/lib/format/eventTime";
import {
  arrivalTiming, departureLabel, matchesArrival, plannedShowtime, AFTER_DINNER_MINUTES, DEFAULT_AFTER_DINNER, DINNER_MINUTES, EARLY_MINUTES, PARK_MINUTES,
  TRAVEL_MINUTES, type ArrivalOptions, type ArrivalPlan,
} from "@/lib/plan/arrival";
import styles from "./ArrivalPlanner.module.css";

type Props = Pick<ArrivalPlan, "slug" | "start" | "title"> & { deadline: number; soldOut: boolean };
const defaults: ArrivalOptions = { mode: "drive", minutes: 20, dinner: false };

export default function ArrivalPlanner({ slug, start, title, deadline, soldOut }: Props) {
  const { plan, status } = useArrivalPlan();
  const active = matchesArrival(plan, slug, start) ? plan : null;
  const [draft, setDraft] = useState<ArrivalOptions | null>(null);
  const [previous, setPrevious] = useState<ArrivalPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [now, setNow] = useState<number | null>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const options = draft ?? active ?? defaults;
  const { leave, arrival } = arrivalTiming(start, options);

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
    const error = await changeArrival(previous, remove ? null : { ...draft, slug, start, title }, deadline);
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
  const replacing = previous && !matchesArrival(previous, slug, start);
  const ready = status === "ready" && now !== null;
  return <div id="arrival" className={styles.root}>
    {plan?.slug === slug && plan.start !== start && <p className="py-2" role="status">
      Your plan was for {plannedShowtime(plan.start)}. The listing now shows {plannedShowtime(start)}.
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
      <label className={styles.dinner}>
        <input type="checkbox" checked={draft.dinner} disabled={busy}
          onChange={e => setDraft({ ...draft, dinner: e.target.checked })} />
        Dinner first (+{DINNER_MINUTES} min)
      </label>
      {draft.dinner && <label className={styles.duration}>
        Dinner to venue
        <select value={draft.afterDinner ?? DEFAULT_AFTER_DINNER} disabled={busy}
          onChange={e => setDraft({ ...draft, afterDinner: Number(e.target.value) })}>
          {AFTER_DINNER_MINUTES.map(minutes => <option value={minutes} key={minutes}>{minutes} min</option>)}
        </select>
      </label>}
      <div className={styles.result} role="status" aria-atomic="true">
        {leave < now ? <strong>That departure time has passed.</strong> : <>
          <strong>{departureLabel(start, draft, now)}</strong>
          <span>Estimated arrival <time dateTime={new Date(arrival).toISOString()}>{formatEventTime(new Date(arrival).toISOString())}</time> · {EARLY_MINUTES} min early</span>
          {draft.mode === "drive" && <span>Includes {PARK_MINUTES} min to park and walk.</span>}
        </>}
      </div>
      {soldOut && <p>Sold out. Plan only if you have tickets.</p>}
      {replacing && <p>Replace your plan for <strong>{previous.title}</strong> ({plannedShowtime(previous.start)})?</p>}
      <div className={styles.actions}>
        <Button variant="secondary" disabled={busy || !ready || leave < now} onClick={() => save()}>
          {replacing ? "Replace plan" : previous ? "Update plan" : "Save arrival plan"}
        </Button>
        {previous && !replacing && <Button variant="quiet" disabled={busy} onClick={() => save(true)}>Remove</Button>}
      </div>
    </div>}
    <div role="status">{status === "unavailable" ? "Can’t read plans on this device." : message}</div>
  </div>;
}

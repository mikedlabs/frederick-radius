"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Pause, Play, Sunrise, Sunset } from "lucide-react";
import { useMounted } from "@/hooks/useSaved";
import { sunTimes } from "@/lib/sun";
import { FREDERICK_CENTER } from "@/lib/geo";
import { easternParts } from "@/lib/tz";
import { seasonalPanorama } from "@/lib/today/seasonal-panorama";
import { useHasDayPreview, useDayPreview, previewWindow } from "./DayPreview";
import styles from "./Dashboard.module.css";

// Decorative views from the local archive. A photo never represents current weather.
const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const accessibleClock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York", timeZoneName: "short" });

export function daylightMoment(date: Date) {
  const { hour } = easternParts(date);
  const { sunrise, sunset, goldenEveningStart, goldenMorningEnd, dusk } = sunTimes(date, FREDERICK_CENTER.lat, FREDERICK_CENTER.lng);
  const morning = sunrise && date < sunrise;
  const evening = sunset && date >= sunset;
  const golden = goldenEveningStart && date >= goldenEveningStart;
  const twilight = evening && dusk && date < dusk;
  const phase = morning ? "Before sunrise" : twilight ? "Twilight" : evening ? "After dark" : golden ? "Golden hour"
    : goldenMorningEnd && date < goldenMorningEnd ? "Morning light" : hour < 12 ? "Morning" : "Afternoon";
  const scene = morning && hour < 5 ? 4 : morning || hour < 12 ? 0 : twilight ? 3 : evening ? 4 : golden ? 2 : 1;
  const target = morning ? sunrise : twilight ? dusk : evening ? null : sunset;
  const minutes = target && Math.ceil((target.getTime() - date.getTime()) / 60_000);
  const duration = minutes && minutes >= 60 ? Math.floor(minutes / 60) + "h " + minutes % 60 + "m" : minutes + " min";
  const detail = minutes ? (morning ? "Sunrise" : twilight ? "Dusk" : "Sunset") + " in " + duration : null;
  return { phase, detail, sunrise, sunset, src: seasonalPanorama(date, scene) };
}

export function DayPhoto() {
  const { selected, previewMinutes } = useDayPreview();
  const src = previewMinutes === null ? seasonalPanorama(selected) : daylightMoment(selected).src;
  const [previous, setPrevious] = useState(src);
  const [ready, setReady] = useState("");
  useEffect(() => {
    if (src !== ready || previous === src) return;
    const timer = window.setTimeout(() => setPrevious(src), 300);
    return () => window.clearTimeout(timer);
  }, [previous, ready, src]);
  // Keep the decoded frame behind the incoming one while scrubbing.
  // The first photo is server rendered and never fades in on navigation.
  const frames = previous === src ? [src] : [previous, src];
  return <span className={styles.scenes}>{frames.map(frame => <Image key={frame} className={styles.photo}
    fill priority alt="" sizes="(min-width: 1440px) 680px, (min-width: 768px) 51vw, 100vw"
    src={frame} data-incoming={frame !== previous && ready !== frame || undefined}
    onLoad={(event) => {
      event.currentTarget.hidden = false;
      if (frame === src) setReady(frame);
    }}
    onError={(event) => { event.currentTarget.hidden = true; }} />)}</span>;
}

function DayPhase() {
  const { selected, previewMinutes } = useDayPreview();
  const { phase, detail } = daylightMoment(selected);
  return <p className={styles.phase} data-day-phase>
    <strong>{previewMinutes !== null && "Preview · "}{phase}</strong>
    {detail && <span>{detail}</span>}
  </p>;
}

export function DayControls() {
  return useHasDayPreview() ? <PreviewControls /> : null;
}

function PreviewControls() {
  const { now, selected, choose, previewMinutes } = useDayPreview();
  const mounted = useMounted();
  const panel = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const { start, length } = previewWindow(now);
  const offset = Math.floor((selected.getTime() - start) / 60_000);
  const { sunrise, sunset } = daylightMoment(now);
  const viewing = previewMinutes !== null;
  useEffect(() => {
    const details = panel.current?.closest("details");
    if (!details) return;
    function reset() {
      if (details?.open) return;
      setPlaying(false);
      choose(null);
    }
    details.addEventListener("toggle", reset);
    return () => details.removeEventListener("toggle", reset);
  }, [choose]);
  useEffect(() => {
    if (!playing) return;
    function pause() { if (document.hidden) setPlaying(false); }
    document.addEventListener("visibilitychange", pause);
    const timer = window.setTimeout(() => {
      if (!viewing || offset >= length - 1) setPlaying(false);
      else choose(Math.min(length - 1, offset + 15));
    }, 320);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", pause);
    };
  }, [choose, length, offset, playing, viewing]);

  function seek(value: number | null) {
    setPlaying(false);
    choose(value);
  }
  return <div ref={panel} className={styles.controls} role="group" aria-label="Preview today in Frederick">
    <DayPhase />
    <div className={styles.transport}>
      <div className={styles.clock}>
        <button type="button" disabled={!mounted} aria-label={playing ? "Pause day preview" : "Play day preview"} onClick={() => {
          if (!playing) choose(offset >= length - 1 ? 0 : offset);
          setPlaying(!playing);
        }}>
          <span>{playing ? <Pause aria-hidden size={12}/> : <Play aria-hidden size={12}/>}</span>
        </button>
        <time dateTime={selected.toISOString()}>{clock.format(selected)}</time>
        {viewing && <button type="button" onClick={() => seek(null)} aria-label="Return to now">Now</button>}
      </div>
      <div className={styles.sun} data-preview-sun role="group" aria-label="Daylight in Frederick">
        {[sunrise, sunset].map((date, i) => date &&
          <button type="button" disabled={!mounted} key={i} onClick={() => seek(Math.floor((date.getTime() - start) / 60_000))}>
            {i ? <Sunset aria-hidden size={17}/> : <Sunrise aria-hidden size={17}/>}
            <span className="sr-only">{i ? "Sunset" : "Sunrise"} </span>
            <time dateTime={date.toISOString()}>{clock.format(date)}</time>
          </button>)}
      </div>
    </div>
    <div className={styles.ruler} style={{ "--progress": (offset / (length - 1)) * 100 + "%" } as CSSProperties}>
      <div aria-hidden className={styles.ticks}>
        {Array.from({ length: length / 15 + 1 }, (_, i) => <i key={i} data-past={i * 15 <= offset || undefined} />)}
      </div>
      <input disabled={!mounted} aria-label="Preview time in Frederick" aria-valuetext={accessibleClock.format(selected)} type="range"
        min={0} max={length - 1} value={offset} onChange={event => seek(Number(event.target.value))} />
      <span aria-hidden className={styles.thumb}/>
    </div>
    <div aria-hidden className={styles.labels}>{[0, 1, 2, 3, 4].map(i =>
      <span key={i}>{i === 4 ? "12 AM" : clock.format(new Date(start + length * 15_000 * i)).replace(":00", "")}</span>)}</div>
  </div>;
}

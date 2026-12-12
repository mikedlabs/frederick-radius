"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowLeftRight, BusFront, ChevronRight, Crosshair, Pause, Play, Search, X } from "lucide-react";
import { shouldLimitLiveEffects } from "@/lib/motion";
import { requestTransitStopFocus, TRANSIT_VEHICLE_POSITION_FRESH_MS } from "@/lib/transit-focus";
import { countyServiceCancelled } from "@/lib/transit-service-calendar";
import { useMounted } from "@/hooks/useSaved";
import { currentTransitVehicles, useLiveVehicles } from "./useLiveVehicles";
import { LINE_BY_ID, LINES, type ExplorerLine } from "./explorerModel";
import TransitAtlas, { lineInk } from "./TransitAtlas";
import styles from "./TransitExplorer.module.css";

function writeLocation(line?: ExplorerLine, vehicle?: string) {
  const url = new URL(window.location.href);
  if (line) url.searchParams.set("route", line.id);
  else url.searchParams.delete("route");
  if (vehicle) url.searchParams.set("vehicle", vehicle);
  else url.searchParams.delete("vehicle");
  if (url.hash === "#my-stop-heading") url.hash = "";
  if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
}

function Badge({ line }: { line: ExplorerLine }) {
  return <span className={styles.badge} style={lineInk(line)} aria-hidden>{line.short}</span>;
}

function usePositionClock() {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const update = () => {
      if (document.visibilityState !== "hidden") setNow(Date.now());
    };
    update();
    const timer = window.setInterval(update, 1_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return now;
}

/** Traverses a published shape only. Elapsed time here controls the visual
 * demonstration, never a location, an arrival estimate or service status. */
function TraceControl({ progress, change }: {
  progress: number | null;
  change: (next: number | null) => void;
}) {
  const [playing, setPlaying] = useState(false);
  const [canPlay, setCanPlay] = useState(false);
  useEffect(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const refresh = () => {
      setCanPlay(!shouldLimitLiveEffects());
      if (shouldLimitLiveEffects() || document.visibilityState === "hidden") setPlaying(false);
    };
    refresh();
    media?.addEventListener("change", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      media?.removeEventListener("change", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  useEffect(() => {
    if (!playing || progress === null) return;
    const timer = window.setTimeout(() => {
      const next = Math.min(100, progress + .5);
      change(next);
      if (next === 100) setPlaying(false);
    }, 75);
    return () => window.clearTimeout(timer);
  }, [playing, progress, change]);
  return <div className={styles.scrub}>
    {canPlay && <button type="button" aria-label={playing ? "Pause route preview" : "Play route preview"}
      onClick={() => {
        if (!playing && (progress == null || progress === 100)) change(0);
        setPlaying(!playing);
      }}>{playing ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}</button>}
    <label>
      <span>Route preview</span>
      <input type="range" min={0} max={100} step={.5} value={progress ?? 0}
        aria-valuetext={progress == null ? "Off" : `${Math.round(progress)}% along the published route`}
        onChange={(event) => { setPlaying(false); change(event.currentTarget.valueAsNumber); }} />
    </label>
    {progress !== null && <button type="button" aria-label="Close route preview"
      onClick={() => { setPlaying(false); change(null); }}><X size={17} aria-hidden /></button>}
  </div>;
}

export default function TransitExplorer() {
  const hydrated = useMounted();
  const [routeId, setRouteId] = useState("");
  const [patternIndex, setPatternIndex] = useState(0);
  const [followId, setFollowId] = useState("");
  const [trace, setTrace] = useState<number | null>(null);
  const [wholeCounty, setWholeCounty] = useState(false);
  const [query, setQuery] = useState("");
  const [lostRoute, setLostRoute] = useState(false);
  const [reset, setReset] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const line = LINE_BY_ID.get(routeId);
  const pattern = line?.patterns[patternIndex];
  const feed = useLiveVehicles();
  const nowMs = usePositionClock();
  const buses = useMemo(() => currentTransitVehicles(feed, nowMs)
    .filter((vehicle) => LINE_BY_ID.has(vehicle.routeId ?? "")), [feed, nowMs]);
  const running = line ? buses.filter((vehicle) => vehicle.routeId === line.id) : buses;
  const following = running.find((vehicle) => vehicle.vehicleId === followId);
  const feedNotice = !nowMs || !feed.loaded ? "Checking bus positions…"
    : countyServiceCancelled(nowMs) ? "County service cancelled"
      : !feed.available || feed.status === "unavailable" ? "Bus positions unavailable"
        : null;
  const status = feedNotice ?? (feed.stale || (!buses.length && (feed.vehicles.length > 0 || feed.feedTimestamp == null
    || Math.abs(nowMs - feed.feedTimestamp * 1000) > TRANSIT_VEHICLE_POSITION_FRESH_MS))
    ? "No current position data"
    : !buses.length ? "No buses reporting"
      : `${buses.length} ${buses.length === 1 ? "bus" : "buses"} live`);
  const search = query.trim().toLocaleLowerCase();
  const lines = search ? LINES.filter((item) =>
    [item.short, item.name, item.destinations].some((label) => label.toLowerCase().includes(search))
    || item.stops.some((stop) => stop.name.toLowerCase().includes(search))) : LINES;
  const stops = line?.stops.filter((stop) =>
    !search || stop.id.includes(search) || stop.name.toLowerCase().includes(search));

  const setup = useCallback((next?: ExplorerLine, vehicle = "") => {
    setRouteId(next?.id ?? "");
    setFollowId(vehicle);
    setPatternIndex(0);
    setTrace(null);
    setLostRoute(false);
    setQuery("");
    setReset((n) => n + 1);
  }, []);
  useEffect(() => {
    const restore = () => {
      const params = new URLSearchParams(window.location.search);
      const id = params.get("route");
      const requested = id ? LINE_BY_ID.get(id) : undefined;
      setup(requested, requested ? params.get("vehicle") ?? "" : "");
      setLostRoute(Boolean(id && !requested));
    };
    const timer = window.setTimeout(restore, 0);
    window.addEventListener("popstate", restore);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("popstate", restore);
    };
  }, [setup]);
  const release = useCallback(() => {
    if (!followId) return;
    setFollowId("");
    writeLocation(LINE_BY_ID.get(routeId));
  }, [followId, routeId]);
  const changeTrace = useCallback((next: number | null) => {
    if (next !== null && trace === null) {
      release();
      setReset((n) => n + 1);
    }
    setTrace(next);
  }, [trace, release]);
  function choose(next?: ExplorerLine, vehicle = "") {
    setup(next, vehicle);
    writeLocation(next, vehicle);
    window.requestAnimationFrame(() => {
      if (panel.current) panel.current.scrollTop = 0;
      const heading = panel.current?.querySelector<HTMLElement>("h2");
      heading?.focus({ preventScroll: true });
      if ((top.current?.getBoundingClientRect().top ?? 100) < 50) {
        top.current?.scrollIntoView({ block: "start", behavior: "instant" });
      }
    });
  }
  function follow(vehicleId: string) {
    setTrace(null);
    setFollowId(vehicleId);
    writeLocation(line, vehicleId);
  }

  return <div data-transit-explorer="" className={styles.browser} ref={top} style={line ? lineInk(line) : undefined}>
    <div className={styles.scene}>
      <TransitAtlas line={line} patternIndex={patternIndex} preview={trace}
        vehicles={trace == null ? running : []} following={following} wholeCounty={wholeCounty}
        onChoose={choose} onRelease={release} reset={reset} />
      {line && pattern && <TraceControl key={line.id + ":" + pattern.id} progress={trace} change={changeTrace} />}
      <div className={styles.foot}>
        {line && pattern ? <>
          <Badge line={line} />
          <div className={styles.message} role="status">
            {trace !== null ? <>Route shape only <span>Toward {pattern.destination}</span></>
              : following ? <>Following bus {following.vehicleId}<span>Reported GPS position</span></>
                : followId ? feedNotice ?? "This bus is no longer reporting a current position."
                  : <>Toward {pattern.destination}<span>{running.length ? "Live positions in either direction" :
                    buses.length ? "No current positions on this route" : status}</span></>}
          </div>
          {trace == null && (followId || running.length > 0) &&
            (running.length > 1 ?
              <select className={styles.follow} value={following?.vehicleId ?? ""}
                aria-label="Follow a bus" onChange={(event) => follow(event.target.value)}>
                <option value="">{following ? "Stop following" : "Follow bus"}</option>
                {running.map((vehicle) => <option key={vehicle.vehicleId} value={vehicle.vehicleId}>
                  Bus {vehicle.vehicleId}
                </option>)}
              </select>
              : <button type="button" className={styles.follow}
                onClick={() => followId ? release() : follow(running[0].vehicleId)}>
                <Crosshair aria-hidden size={16} /> {followId ? "Release" : "Follow bus"}
              </button>)}
        </> : <>
          <BusFront size={19} aria-hidden className={styles.icon} />
          <div role="status" className={styles.message}>{lostRoute ? "That route is unavailable." : status}
            <span>{buses.length ? "Bus icons show reported positions." : "Choose a route to see its stops."}</span>
          </div>
          <button type="button" className={styles.follow} onClick={() => {
            setWholeCounty(!wholeCounty);
            setReset((n) => n + 1);
          }}>{wholeCounty ? "City view" : "County view"}</button>
        </>}
      </div>
    </div>

    <div className={styles.panel} ref={panel}>
      <div className={styles.panelTop}>
        <div className={styles.heading}>
          <h2 tabIndex={-1}>{line ? <><Badge line={line} />{line.name}</> : "Bus routes"}</h2>
          {line ? <button type="button" onClick={() => choose()}><ArrowLeft size={15} aria-hidden />All routes</button>
            : <span>{LINES.length} routes</span>}
        </div>
        {line && pattern && line.patterns.length > 1 &&
          <button type="button" className={styles.direction} aria-label={`Change route pattern. Showing ${pattern.destination}, ${patternIndex + 1} of ${line.patterns.length}`}
            onClick={() => {
              setPatternIndex((patternIndex + 1) % line.patterns.length);
              release();
              setTrace(null);
              setReset((n) => n + 1);
            }}>
            <span>Toward {pattern.destination}{line.patterns.length > 2 && ` (${patternIndex + 1}/${line.patterns.length})`}</span>
            <ArrowLeftRight size={17} aria-hidden />
          </button>}
        <label className={styles.search}>
          <Search size={17} aria-hidden />
          <input type="search" disabled={!hydrated} value={query} onChange={(event) => setQuery(event.target.value)}
            aria-label={line ? "Find a stop on this route" : "Filter bus routes"}
            placeholder={line ? "Find a stop" : "Route, destination or stop"} />
        </label>
        {line && <p className={styles.scope}>{stops?.length} {stops?.length === 1 ? "stop" : "stops"} · All directions</p>}
      </div>
      {line ? <ul className={styles.list} aria-label="Route stops">
        {stops?.map((stop) => <li key={stop.id}>
          <button type="button" onClick={() => requestTransitStopFocus({ stopId: stop.id, selectForRider: true })}>
            <i className={styles.dot} aria-hidden /><span>{stop.name}</span><ChevronRight size={15} aria-hidden />
          </button>
        </li>)}
      </ul> : <ul className={styles.list} aria-label="County bus routes">
        {lines.map((item) => <li key={item.id}>
          <button type="button" onClick={() => choose(item)}>
            <Badge line={item} />
            <span><strong>{item.name}</strong><small>{item.destinations}</small></span>
            <ChevronRight size={16} aria-hidden />
          </button>
        </li>)}
      </ul>}
      {(line ? !stops?.length : !lines.length) && <div className={styles.none} role="status">
        No matching {line ? "stops" : "routes"}. <button type="button" onClick={() => setQuery("")}>Clear search</button>
      </div>}
    </div>
  </div>;
}

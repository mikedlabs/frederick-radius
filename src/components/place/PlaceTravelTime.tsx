"use client";

import { useEffect, useRef, useState } from "react";
import { Car, Footprints } from "lucide-react";
import { isValidCoord, type LngLat } from "@/lib/geo";

type Props = { origin: LngLat & { expiresAt: number }; destination: LngLat };
type Times = { walk: number | null; drive: number | null };

function minutes(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function estimate(data: unknown): Times | null {
  if (!data || typeof data !== "object") return null;
  const walk = minutes("walkMin" in data && data.walkMin);
  const drive = minutes("driveMin" in data && data.driveMin);
  if (walk === null && drive === null) return null;
  // A long walk is still useful when no driving estimate is available.
  return { walk: drive !== null && walk !== null && walk > 35 ? null : walk, drive };
}

function duration(value: number) {
  if (value === 0) return "under 1 min";
  if (value < 60) return `about ${value} min`;
  const remainder = value % 60;
  return `about ${Math.floor(value / 60)} hr` + (remainder ? ` ${remainder} min` : "");
}

export default function PlaceTravelTime({ origin, destination }: Props) {
  if (!isValidCoord(origin) || !isValidCoord(destination) || !Number.isFinite(origin.expiresAt)) return null;
  // Match the request precision. The visitor's location stays coarse, even in memory here.
  const body = JSON.stringify({
    lat: Number(destination.lat.toFixed(5)), lng: Number(destination.lng.toFixed(5)),
    fromLat: Number(origin.lat.toFixed(3)), fromLng: Number(origin.lng.toFixed(3)),
  });
  // The sheet is keyed by slug. A more precise destination can also replace a
  // provisional pin for the same place, or the visitor can supply a fresh fix.
  return <RouteEstimate key={`${body}:${origin.expiresAt}`} body={body} expiresAt={origin.expiresAt} />;
}

function RouteEstimate({ body, expiresAt }: { body: string; expiresAt: number }) {
  // The sheet provider clears expired origins on a timer and on page resume.
  const [state, setState] = useState<"idle" | "loading" | "unavailable" | Times | null>(
    () => Date.now() < expiresAt ? "idle" : null,
  );
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => { cancel.current?.(); }, []);

  async function check() {
    if (cancel.current) return;
    if (Date.now() >= expiresAt) return setState(null);
    const controller = new AbortController();
    const timeout = globalThis.setTimeout(() => {
      controller.abort();
      cancel.current = null;
      setState(Date.now() < expiresAt ? "unavailable" : null);
    }, 7_500);
    cancel.current = () => {
      globalThis.clearTimeout(timeout);
      controller.abort();
    };
    setState("loading");
    let result: Times | null = null;
    try {
      const response = await fetch("/api/travel-time", {
        method: "POST", headers: { "Content-Type": "application/json" }, body, signal: controller.signal,
      });
      if (response.ok) result = estimate(await response.json());
    } catch {
      // A retry always requires another tap.
    }
    if (controller.signal.aborted) return;
    globalThis.clearTimeout(timeout);
    cancel.current = null;
    setState(Date.now() < expiresAt ? result ?? "unavailable" : null);
  }

  if (!state) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium tabular-nums"
      style={{ color: "var(--app-ink-2)" }} aria-live="polite" aria-atomic="true">
      {typeof state === "string" ? (
        <button type="button" onClick={check} disabled={state === "loading"}
          className="tap-44 inline-flex min-h-11 max-w-full items-center gap-2 rounded-[var(--app-radius-md)] border px-3 py-1 font-semibold disabled:opacity-60"
          style={{ borderColor: "var(--app-control-border)", color: "var(--app-ink)" }}>
          <Footprints className="h-4 w-4 shrink-0" aria-hidden />
          {state === "loading" ? "Checking travel time…" :
            state === "unavailable" ? "Try travel time again" : "Check walk and drive time"}
        </button>
      ) : (
        <>
          {state.walk !== null && (
            <span className="inline-flex items-center gap-1">
              <Footprints className="h-4 w-4 shrink-0" aria-hidden />
              Walk · {duration(state.walk)}
            </span>
          )}
          {state.drive !== null && (
            <span className="inline-flex items-center gap-1">
              <Car className="h-4 w-4 shrink-0" aria-hidden />
              Drive · {duration(state.drive)}
            </span>
          )}
        </>
      )}
    </div>
  );
}

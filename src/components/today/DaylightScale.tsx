"use client";

import { Sunrise, Sunset } from "lucide-react";
import { FREDERICK_CENTER } from "@/lib/geo";
import { sunTimes } from "@/lib/sun";
import { useDayPreview, useHasDayPreview } from "./DayPreview";
import styles from "./DaylightScale.module.css";

const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hour: "numeric", minute: "2-digit",
});

type SolarTimes = {
  sunriseTime?: string | null;
  sunsetTime?: string | null;
};

/** Only the real Frederick date controls these two readings. The archive
 * preview may move the photograph without changing the weather report. */
export default function DaylightScale({ initialNow, ...fallback }: SolarTimes & { initialNow?: number }) {
  const hasPreview = useHasDayPreview();
  if (initialNow == null) return <Endpoints {...fallback} />;
  return hasPreview ? <CurrentDay /> : <ForDay now={new Date(initialNow)} />;
}

function CurrentDay() {
  const { now } = useDayPreview();
  return <ForDay now={now} />;
}

function ForDay({ now }: { now: Date }) {
  const { sunrise, sunset } = sunTimes(now, FREDERICK_CENTER.lat, FREDERICK_CENTER.lng);
  return <Endpoints
    sunriseTime={sunrise && clock.format(sunrise)}
    sunsetTime={sunset && clock.format(sunset)}
    sunrise={sunrise}
    sunset={sunset}
  />;
}

function Endpoints({ sunriseTime, sunsetTime, sunrise, sunset }: SolarTimes & {
  sunrise?: Date | null;
  sunset?: Date | null;
}) {
  if (!sunriseTime && !sunsetTime) return null;
  return (
    <span className={styles.scale} data-daylight-scale>
      {sunriseTime && <span data-weather-fact className={styles.endpoint}>
        <Sunrise size={18} aria-hidden />
        <span className="sr-only">Sunrise </span>
        {sunrise ? <time dateTime={sunrise.toISOString()}>{sunriseTime}</time> : <span>{sunriseTime}</span>}
      </span>}
      {sunsetTime && <span data-weather-fact className={styles.endpoint}>
        <Sunset size={18} aria-hidden />
        <span className="sr-only">Sunset </span>
        {sunset ? <time dateTime={sunset.toISOString()}>{sunsetTime}</time> : <span>{sunsetTime}</span>}
      </span>}
    </span>
  );
}

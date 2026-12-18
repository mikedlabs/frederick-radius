import type { ReactNode } from "react";
import Link from "next/link";
import Skeleton from "@/components/ui/Skeleton";
import { ChevronRight } from "lucide-react";
import AppTransitionLink from "@/components/nav/AppTransitionLink";
import AnimatedSkyGlyph, { type SkyVariant } from "./AnimatedSkyGlyph";
import DaylightScale from "./DaylightScale";
import { DayControls } from "./DayScenes";
import { aqiParameterLabel } from "@/lib/air-quality";
import styles from "./TodayCard.module.css";

import SourceChip from "@/components/ui/SourceChip";
import FreshnessChip from "@/components/ui/FreshnessChip";

export type TodayWeatherViewProps = {
  /** Presentation only. Masthead keeps routine detail behind an explicit disclosure. */
  density?: "standard" | "masthead";
  headline: string;
  condition: string;
  temperatureF: number | null;
  highF: number | null;
  lowF?: number | null;
  retainedHighIssuedAt?: string | null;
  sunriseTime?: string | null;
  sunsetTime?: string | null;
  daylightAsOf?: number;
  actionableHeadline?: boolean;
  sun: { label: string; time: string } | null;
  variant: SkyVariant | null;
  forecastAvailable: boolean;
  issuedAt: string | null;
  safetyNote: string | null;
  /** The note only reports a missing air-quality reading. The masthead keeps
   *  it inside the forecast details instead of a first-screen line. */
  safetyNoteRoutine?: boolean;
  /** The fresh AirNow observation with the highest index. Routine readings
   *  stay with their observation time in the expanded forecast. */
  airQuality?: { aqi: number; category: string; parameter: string; observedAt: string | null } | null;
  daylight?: ReactNode;
  children?: ReactNode;
};

/** NWS issuance is provider evidence, never the clock that rendered the card.
 * Include the date so yesterday's cached issue cannot read as today's update. */
function forecastIssuance(value: string | null) {
  if (!value?.trim()) return null;
  const issued = new Date(value);
  if (!Number.isFinite(issued.getTime())) return null;
  return {
    dateTime: issued.toISOString(),
    label: new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(issued),
  };
}

const airClock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hour: "numeric", minute: "2-digit", timeZoneName: "short",
});
const airDay = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", month: "short", day: "numeric",
});

/** A routine reading is printed with its number, pollutant and observation
 * hour, so a quiet day shows that the air was checked and what it read. The
 * claim names its pollutant: AirNow observations are pollutant-specific, so
 * an ozone value is never a verdict on the air as a whole, and a pollutant
 * with no fresh reading (PM2.5 during a smoke alert, say) gets no claim. The
 * day rides with the hour because a late reading can cross midnight. */
function AirQualityEvidence({ reading }: { reading: NonNullable<TodayWeatherViewProps["airQuality"]> }) {
  const observed = reading.observedAt ? new Date(reading.observedAt) : null;
  const pollutant = aqiParameterLabel(reading.parameter).replace(/^./, (character) => character.toUpperCase());
  return (
    <p data-weather-air-quality className={styles.safetyNote}>
      {pollutant} is in the {reading.category.toLowerCase()} range (AQI {reading.aqi}).
      {observed && Number.isFinite(observed.getTime()) && <>
        {" "}The AirNow reading is from <time dateTime={observed.toISOString()}>
          {airClock.format(observed)} on {airDay.format(observed)}
        </time>.
      </>}
    </p>
  );
}

function FullForecastLink({ unavailable = false }: { unavailable?: boolean }) {
  return (
    <AppTransitionLink href="/pulse?open=weather" prefetch={false} tabIndex={0} className={styles.forecastLink}>
      <span data-weather-message={unavailable || undefined}>{unavailable ? "Forecast unavailable" : "Full forecast"}</span><ChevronRight aria-hidden className="h-4 w-4" />
      <span className="sr-only">{unavailable ? ". Full forecast for Frederick." : " for Frederick."}</span>
    </AppTransitionLink>
  );
}

/** Suspense keeps the existing forecast route available without claiming a read. */
export function WeatherPending() {
  return (
    <section aria-label="Frederick forecast" data-weather-state="pending"
      className={`${styles.unavailable} ${styles.masthead} ${styles.pending}`}>
      <div data-weather-message className={styles.pendingRead} role="status" aria-label="Forecast pending" aria-busy="true">
        <Skeleton.Block width="2.5rem" height="1.125rem" />
        <Skeleton.Block width="5rem" height="0.75rem" />
      </div>
      <FullForecastLink />
    </section>
  );
}

type DailyWeatherFacts = Pick<
  TodayWeatherViewProps,
  "lowF" | "sunriseTime" | "sunsetTime" | "daylightAsOf" | "retainedHighIssuedAt" | "airQuality"
> & {
  highF?: number | null;
  airQualityUnavailable?: boolean;
  alertsUnavailable?: boolean;
};

/** Keep each abbreviated value and its full spoken label together. An earlier
 * forecast must stay distinct from a new high even in the collapsed strip. */
function RangeValue({ label, value }: { label: "High" | "Low" | "Earlier high"; value?: number | null }) {
  if (value == null) return null;
  const abbreviated = label !== "Earlier high";
  return <span>
    {abbreviated && <span aria-hidden>{label[0]} </span>}
    <span data-weather-fact>
      <span className={abbreviated ? "sr-only" : undefined}>{label} </span>
      <span>{value}°</span>
    </span>
  </span>;
}

function DailyFacts({
  highF, lowF, retainedHighIssuedAt, sunriseTime, sunsetTime, daylightAsOf, children,
}: DailyWeatherFacts & { children?: ReactNode }) {
  return <span data-weather-stats className={styles.dailyFacts}>
    <span className={styles.reading}>
      {children}
      <RangeValue label={retainedHighIssuedAt ? "Earlier high" : "High"} value={highF} />
      <RangeValue label="Low" value={lowF} />
    </span>
    <DaylightScale initialNow={daylightAsOf} sunriseTime={sunriseTime} sunsetTime={sunsetTime} />
  </span>;
}

function MissingForecast(facts: DailyWeatherFacts) {
  return <>
    <DailyFacts {...facts}><FullForecastLink unavailable /></DailyFacts>
    <EarlierHighSource issuedAt={facts.retainedHighIssuedAt} />
    {facts.airQuality && <AirQualityEvidence reading={facts.airQuality} />}
    <MissingSafety {...facts} />
  </>;
}

function MissingSafety({ airQualityUnavailable, alertsUnavailable }: DailyWeatherFacts) {
  if (!airQualityUnavailable && !alertsUnavailable) return null;
  const note = alertsUnavailable
    ? airQualityUnavailable ? "Weather-alert and air-quality checks are unavailable." : "The weather-alert feed is unavailable."
    : "The air-quality reading is unavailable.";
  return <p data-weather-safety-note className={styles.safetyNote} role="status">{note}</p>;
}

function EarlierHighSource({ issuedAt }: { issuedAt?: string | null }) {
  const issued = issuedAt && forecastIssuance(issuedAt);
  return issued ? <p className={styles.issuance}>The daytime high is from the NWS forecast issued on <time dateTime={issued.dateTime}>{issued.label}</time>.</p> : null;
}

export function WeatherUnavailable({ density = "standard", ...facts }: DailyWeatherFacts & { density?: TodayWeatherViewProps["density"] } = {}) {
  return (
    <section aria-label="Weather unavailable" data-weather-state="unavailable" data-weather-density={density}
      className={density === "masthead" ? styles.compactUnavailable : styles.unavailable}>
      {density === "masthead" ? <MissingForecast {...facts} /> : <>
        <span data-weather-message>The NWS forecast is briefly unavailable.</span>
        <Link href="/pulse?open=weather" prefetch={false} className={styles.forecastLink}>County status</Link>
        <MissingSafety {...facts} />
      </>}
    </section>
  );
}

/** Shared factual presentation. Provider reads, verdicts, sun calculations,
 * live daylight, and offline capture remain owned by the server composition. */
export default function TodayWeatherView({
  headline, condition, temperatureF, highF, lowF, sunriseTime, sunsetTime, daylightAsOf, retainedHighIssuedAt, actionableHeadline, sun, variant,
  forecastAvailable, issuedAt, safetyNote, safetyNoteRoutine = false, airQuality = null, daylight, children, density = "standard",
}: TodayWeatherViewProps) {
  const issuance = forecastIssuance(issuedAt);
  const hasDistinctRead = Boolean(headline && headline !== condition);
  const Condition = hasDistinctRead ? "p" : "h2";
  const provenance = (
    <>
      <p data-weather-source data-weather-scope className={styles.source}><SourceChip label="NWS forecast · Frederick" /></p>
      <p data-weather-issuance className={styles.issuance}>
        {issuance ? <FreshnessChip iso={issuance.dateTime} subject="Forecast" issuedLabel={issuance.label} /> : "Issue time unavailable"}
      </p>
    </>
  );

  if (density === "masthead") {
    const day = { highF, lowF, retainedHighIssuedAt, sunriseTime, sunsetTime, daylightAsOf };
    // Unavailable readings do not take primary space. A missing air-quality
    // reading joins the forecast evidence; a missing alert feed, or a note
    // with no forecast to disclose, stays in the first read.
    const noteInDetails = Boolean(safetyNote && safetyNoteRoutine && forecastAvailable);
    // First-read notes keep data-weather-safety-note; a routine note inside
    // the details is marked separately so it never reads as a first-read fact.
    const safetyLine = safetyNote
      ? noteInDetails
        ? <p data-weather-routine-note className={styles.safetyNote}>{safetyNote}</p>
        : <p data-weather-safety-note role="status" className={styles.safetyNote}>{safetyNote}</p>
      : null;
    return (
      <section
        aria-label="Today in Frederick"
        data-weather-state={forecastAvailable ? "available" : "safety-only"}
        data-weather-density={density}
        className={`${styles.card} ${styles.masthead}`}
      >
        {children}
        {forecastAvailable ? (
          <details className={styles.forecastDetails}>
            <summary data-today-weather-summary>
              <span className="sr-only">Forecast details for Frederick. </span>
              <DailyFacts {...day}>
                <span className={styles.current}>
                  {variant && <AnimatedSkyGlyph as="span" variant={variant} size={24} className={styles.glyph} />}
                  {temperatureF !== null ? (
                    <span data-weather-temperature className={styles.temperature}>
                      <span className="sr-only">{temperatureF} degrees Fahrenheit forecast</span>
                      <span aria-hidden="true">{temperatureF}°</span>
                    </span>
                  ) : <span>Forecast</span>}
                  {condition && <span className="sr-only"> {condition}</span>}
                </span>
              </DailyFacts>
              <span data-weather-disclosure-cue className={styles.summaryCue} aria-hidden="true"><ChevronRight size={15} /></span>
            </summary>
            <div className={styles.forecastEvidence}>
              {condition && <p data-weather-condition className={styles.condition}>{condition}</p>}
              {provenance}
              <EarlierHighSource issuedAt={retainedHighIssuedAt} />
              {hasDistinctRead && !actionableHeadline && <p className={styles.safetyNote}>{headline}</p>}
              {airQuality && <AirQualityEvidence reading={airQuality} />}
              {noteInDetails && safetyLine}
              {daylight && <p className={styles.safetyNote}>{daylight}</p>}
              <FullForecastLink />
              <DayControls />
            </div>
          </details>
        ) : (
          <MissingForecast {...day} airQuality={airQuality} />
        )}
        {headline && (actionableHeadline || !forecastAvailable) &&
          <h2 data-weather-headline aria-live={actionableHeadline ? "polite" : undefined} className={styles.headline}>{headline}</h2>}
        {!noteInDetails && safetyLine}
      </section>
    );
  }

  return (
    <section
      aria-label="Today in Frederick"
      data-weather-state={forecastAvailable ? "available" : "safety-only"}
      data-weather-density={density}
      className={styles.card}
    >
      {children}
      {hasDistinctRead && <h2 aria-live={actionableHeadline ? "polite" : undefined} className={styles.headline}>{headline}</h2>}
      {forecastAvailable ? (
        <>
          <div className={styles.reading}>
            {temperatureF !== null && (
              <span className={styles.temperature}>
                <span className="sr-only">{temperatureF} degrees Fahrenheit forecast</span>
                <span aria-hidden="true">{temperatureF}°</span>
              </span>
            )}
            <div className={styles.details}>
              {condition && <Condition className={styles.condition}>{condition}</Condition>}
              {provenance}
            </div>
            {variant && <AnimatedSkyGlyph variant={variant} size={44} className={styles.glyph} />}
          </div>
          {(highF !== null || sun) && (
            <p className={styles.stats}>
              {highF !== null && <span>{`High ${highF}°`}</span>}
              {(sun || daylight) && <span>{sun ? `${sun.label} ${sun.time}` : null}{daylight}</span>}
            </p>
          )}
        </>
      ) : (
        <p className={styles.safetyNote}>The NWS forecast is briefly unavailable.</p>
      )}
      {forecastAvailable && airQuality && <AirQualityEvidence reading={airQuality} />}
      {safetyNote && <p className={styles.safetyNote}>{safetyNote}</p>}
    </section>
  );
}

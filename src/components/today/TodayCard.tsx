import { getNwsForecast, iconForShortForecast } from "@/lib/integrations/nws";
import { FREDERICK_CENTER } from "@/lib/geo";
import { sunTimes } from "@/lib/sun";
import DaylightLeftInline from "@/components/today/DaylightLeftInline";
import { forecastTemperatureF } from "@/lib/today/forecast-range";
import { frederickForecastRange } from "@/lib/today/retained-forecast-high";
import { activeNwsAlerts, isFreshNwsAlertsResult } from "@/lib/weather-safety";
import { weatherVerdict } from "@/lib/weather-verdict";
import { getNwsAlertsResult, type NwsAlertsResult } from "@/lib/integrations/nws-alerts";
import { airQualityObservedAt, getAirQuality, isFreshAqiObservation, pickWorstAqi } from "@/lib/integrations/airnow";
import type { SkyVariant } from "./AnimatedSkyGlyph";
import TodayWeatherView, { WeatherUnavailable, type TodayWeatherViewProps } from "./TodayWeatherView";

import OfflineTodayCapture from "@/components/pwa/OfflineTodayCapture";
import { easternDayKey } from "@/lib/tz";
import { withDeadlineFallback } from "@/lib/promise-deadline";

export { WeatherUnavailable };

/** The hero is a glance, not a live-feed loading screen. Cached safety data is
 * normally immediate. A cold provider gets enough time to produce a trustworthy
 * first read inside the page's streaming boundary; a degraded provider still
 * collapses to an explicit unavailable note. */
export const TODAY_SAFETY_GLANCE_DEADLINE_MS = 2_500;

/** Server composition for Today's compact weather read. All three provider
 * reads keep their existing parallel deadlines; the pure view presents only
 * derived facts and the forecast's actual issuance time. */

// The weather read beside the greeting comes from lib/weather-verdict —
// the SAME engine NowIntel uses — so the hero and the "right now" line
// can never disagree about one sky in one viewport. (This card used to
// carry its own moodLine() with a fog branch the shared engine lacked;
// the 4:18 AM audit caught "Low and gray." here over "A fine day to get
// out." below. One engine owns the read now.)

function fmtTime(d: Date | null): string | null {
  if (!d) return null;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

export function compactWeatherRead({
  verdict,
  condition,
  alertsAvailable,
  airQualityAvailable,
  activeAlertCount,
  airQualityIndex,
}: {
  verdict: string;
  condition: string;
  alertsAvailable: boolean;
  airQualityAvailable: boolean;
  activeAlertCount: number;
  airQualityIndex: number | null;
}): {
  headline: string;
  safetyNote: string | null;
  /** True when only the air-quality reading is missing. That note is routine
   *  evidence and may sit behind the forecast details; a missing alert feed
   *  is safety-relevant and stays in the first read. */
  safetyNoteRoutine: boolean;
} {
  const safetyFeedsIncomplete = !alertsAvailable || !airQualityAvailable;
  const hasActionableSafetySignal =
    activeAlertCount > 0 ||
    (airQualityIndex !== null && airQualityIndex > 100);
  const hasForecast = Boolean(condition.trim());

  if (
    safetyFeedsIncomplete &&
    !hasActionableSafetySignal &&
    hasForecast
  ) {
    const safetyNote =
      !alertsAvailable && !airQualityAvailable
        ? "Weather-alert and air-quality checks are unavailable."
        : !alertsAvailable
          ? "The weather-alert feed is unavailable."
          : "The air-quality reading is unavailable.";
    return {
      headline: sentenceCaseForecast(condition),
      safetyNote,
      safetyNoteRoutine: alertsAvailable,
    };
  }

  // A serious air reading must keep its headline without implying that
  // weather alerts were also checked.
  if (!alertsAvailable) {
    return { headline: verdict, safetyNote: "The weather-alert feed is unavailable.", safetyNoteRoutine: false };
  }

  // An active alert owns the headline. It does not make a missing reading
  // disappear: the routine note still waits behind the forecast details, so
  // an alert day never reads as though the air was checked and found fine.
  if (!airQualityAvailable && hasForecast) {
    return {
      headline: verdict,
      safetyNote: "The air-quality reading is unavailable.",
      safetyNoteRoutine: true,
    };
  }

  return { headline: verdict, safetyNote: null, safetyNoteRoutine: false };
}

/** NWS short forecasts arrive in headline case. In a sentence-scale weather
 * read that makes ordinary conditions look like a generated title, so present
 * the provider text as natural sentence case without changing its meaning. */
export function sentenceCaseForecast(value: string): string {
  const normalized = value.trim().toLowerCase();
  return normalized ? normalized[0].toUpperCase() + normalized.slice(1) : "";
}

export default async function TodayCard({ density = "standard" }: { density?: TodayWeatherViewProps["density"] } = {}) {
  const now = new Date();

  // Weather alone cannot authorize "great time to get out." Fetch the official
  // alert feed and current AQI beside it, with short ceilings so a slow safety
  // provider never holds the whole hero hostage. A failed alert feed is carried
  // forward explicitly; the verdict then falls back to neutral copy.
  const [forecast, alertResult, airObservations] = await Promise.all([
    withDeadlineFallback(
      getNwsForecast(FREDERICK_CENTER),
      TODAY_SAFETY_GLANCE_DEADLINE_MS,
      null,
    ),
    withDeadlineFallback<NwsAlertsResult>(
      getNwsAlertsResult(),
      TODAY_SAFETY_GLANCE_DEADLINE_MS,
      { alerts: [], available: false },
    ),
    withDeadlineFallback(
      getAirQuality(FREDERICK_CENTER, {
        deadlineMs: TODAY_SAFETY_GLANCE_DEADLINE_MS,
      }),
      TODAY_SAFETY_GLANCE_DEADLINE_MS,
      null,
    ),
  ]);
  const cur = forecast?.hourly?.[0] ?? null;
  const tempNow = forecastTemperatureF(cur);
  const condition = cur?.shortForecast ?? "";
  const { highF, lowF, retainedHighIssuedAt } = await frederickForecastRange(forecast, now);
  const st = sunTimes(now, FREDERICK_CENTER.lat, FREDERICK_CENTER.lng);
  const dayFacts = {
    highF, lowF, retainedHighIssuedAt,
    sunriseTime: fmtTime(st.sunrise), sunsetTime: fmtTime(st.sunset),
    daylightAsOf: st.sunrise && st.sunset ? now.getTime() : undefined,
  };
  const freshAir = (airObservations ?? []).filter((obs) => isFreshAqiObservation(obs, now));
  const worstAir = pickWorstAqi(freshAir);
  const airQualityAvailable = airObservations !== null && freshAir.length > 0;
  const airQualitySummary = worstAir ? {
    aqi: worstAir.aqi,
    category: worstAir.category.name,
    parameter: worstAir.parameter,
    observedAt: airQualityObservedAt(worstAir)?.toISOString() ?? null,
  } : null;
  // An in-force warning still matters if the next feed check fails.
  // Only a current feed check can justify an all-clear.
  const alertsAvailable = isFreshNwsAlertsResult(alertResult, now);
  const activeAlerts = activeNwsAlerts(alertResult.alerts, now);
  const hasSafetySignal =
    activeAlerts.length > 0 ||
    (worstAir !== null && worstAir.aqi > 100);

  // Alerts and measured air quality still deserve the top slot when the
  // ordinary forecast fails. If every live conditions feed is quiet or
  // unavailable, collapse to the small handoff above instead of manufacturing
  // a weather read from defaults.
  if (!cur && !hasSafetySignal) {
    return (
      <WeatherUnavailable
        density={density}
        {...dayFacts}
        airQuality={airQualitySummary}
        airQualityUnavailable={!airQualityAvailable}
        alertsUnavailable={!alertsAvailable}
      />
    );
  }

  // The standard weather card also carries a cue for the next sun event.
  let sun: { label: string; time: string } | null = null;
  if (st.sunrise && now < st.sunrise) {
    sun = { label: "Sunrise", time: fmtTime(st.sunrise)! };
  } else if (st.sunset && now < st.sunset) {
    sun = { label: "Sunset", time: fmtTime(st.sunset)! };
  } else {
    const tmrw = sunTimes(new Date(now.getTime() + 86_400_000), FREDERICK_CENTER.lat, FREDERICK_CENTER.lng);
    if (tmrw.sunrise) sun = { label: "Sunrise", time: fmtTime(tmrw.sunrise)! };
  }

  // Always run the verdict: official alerts/AQI must still surface if the
  // ordinary forecast fails. Placeholder weather fields cannot produce a
  // positive read because weatherAvailable explicitly fails closed below.
  // The hero takes the BRIEF (one observation), never the full advice
  // line — the greeting already spends words here, and the counsel lives
  // in NowIntel below (owner report, 2026-07-19: too much text up top).
  const verdict = weatherVerdict({
    temp: tempNow ?? 70,
    shortForecast: cur?.shortForecast ?? "",
    precipNow: cur?.probabilityOfPrecipitation ?? 0,
    forecastHigh: retainedHighIssuedAt ? null : highF,
    activeAlerts,
    airQuality: worstAir ? { aqi: worstAir.aqi, category: worstAir.category.name } : null,
    airQualityParameters: freshAir.map((observation) => observation.parameter),
    alertsAvailable,
    airQualityAvailable,
    weatherAvailable: Boolean(cur && forecast),
    hourly: forecast?.hourly ?? [],
    now,
  }).brief;
  const weatherRead = compactWeatherRead({
    verdict,
    condition,
    alertsAvailable,
    airQualityAvailable,
    activeAlertCount: activeAlerts.length,
    airQualityIndex: worstAir?.aqi ?? null,
  });

  // Daytime by real sun times (the glyph's sun/moon depends on it).
  const isDay = st.sunrise && st.sunset ? now >= st.sunrise && now < st.sunset : true;
  const variant: SkyVariant | null = condition
    ? iconForShortForecast(condition, isDay)
    : null;

  return (
    <TodayWeatherView
      density={density}
      headline={weatherRead.headline}
      condition={sentenceCaseForecast(condition)}
      temperatureF={tempNow}
      {...dayFacts}
      actionableHeadline={hasSafetySignal}
      sun={cur ? sun : null}
      variant={variant}
      forecastAvailable={Boolean(cur)}
      issuedAt={forecast?.asOf ?? null}
      safetyNote={weatherRead.safetyNote}
      safetyNoteRoutine={weatherRead.safetyNoteRoutine}
      airQuality={airQualitySummary}
      daylight={density === "standard" && cur && (highF != null || sun) ? <DaylightLeftInline /> : undefined}
    >
      <OfflineTodayCapture
        snapshot={{
          dayKey: easternDayKey(now),
          weather: {
            headline: weatherRead.headline || condition,
            condition: condition || undefined,
            temperatureF: tempNow ?? undefined,
            highF: highF ?? undefined,
            safetyNote: weatherRead.safetyNote ?? undefined,
          },
        }}
      />
    </TodayWeatherView>
  );
}

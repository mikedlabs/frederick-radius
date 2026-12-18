import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NwsForecast } from "@/lib/integrations/nws";
import type { NwsAlert } from "@/lib/integrations/nws-alerts";
import type { AqiObservation } from "@/lib/integrations/airnow";
import TodayCard, { TODAY_SAFETY_GLANCE_DEADLINE_MS } from "./TodayCard";
import TodayWeatherView from "./TodayWeatherView";

const providers = vi.hoisted(() => ({
  forecast: vi.fn(),
  alerts: vi.fn(),
  air: vi.fn(),
  capture: vi.fn(() => null),
}));

vi.mock("@/lib/integrations/nws", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/integrations/nws")>(),
  getNwsForecast: providers.forecast,
}));
vi.mock("@/lib/integrations/nws-alerts", () => ({ getNwsAlertsResult: providers.alerts }));
vi.mock("@/lib/integrations/airnow", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/integrations/airnow")>(),
  getAirQuality: providers.air,
}));
vi.mock("@/components/nav/AppTransitionLink", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) =>
    createElement("a", { href, className }, children),
}));
vi.mock("@/components/pwa/OfflineTodayCapture", () => ({ default: providers.capture }));
vi.mock("@/components/today/DaylightLeftInline", () => ({
  default: () => createElement("span", { "data-live-daylight": true }, " · 5h 40m of daylight left"),
}));

const NOW = new Date("2026-10-08T14:00:00.000Z");
const FORECAST: NwsForecast = {
  asOf: "2026-10-08T11:35:00.000Z",
  hourly: [{
    startTime: "2026-10-08T14:00:00.000Z",
    endTime: "2026-10-08T15:00:00.000Z",
    temperature: 72,
    temperatureUnit: "F",
    shortForecast: "Mostly Sunny",
    windSpeed: "5 mph",
    windDirection: "NW",
    probabilityOfPrecipitation: 0,
    icon: "",
  }],
  daily: [{
    startTime: "2026-10-08T10:00:00.000Z",
    endTime: "2026-10-08T22:00:00.000Z",
    temperature: 76,
    temperatureUnit: "F",
    shortForecast: "Mostly Sunny",
    windSpeed: "5 mph",
    windDirection: "NW",
    isDaytime: true,
    icon: "",
  }],
};
const GOOD_AIR: AqiObservation = {
  parameter: "PM2.5", aqi: 42, category: { id: 1, name: "Good", color: "#315A43" },
  reportingArea: "Frederick", dateObserved: "2026-10-08", hourObserved: 9,
};
const WARNING: NwsAlert = {
  id: "fixture-warning", event: "Flash Flood Warning", headline: "Flash Flood Warning",
  description: "", severity: "Severe", urgency: "Immediate", certainty: "Observed",
  starts_at: "2026-10-08T13:00:00.000Z", ends_at: "2026-10-08T16:00:00.000Z",
  area: "Frederick County, MD", url: "https://api.weather.gov/alerts/fixture-warning",
};

async function renderCard() {
  return renderToStaticMarkup(await TodayCard());
}
const visibleText = (html: string) => html.replace(/<[^>]+>/g, "");
const AIR_READING = "PM2.5 is in the good range (AQI 42). The AirNow reading is from 9:00 AM EDT on Oct 8.";
const SMOKE_ALERT: NwsAlert = {
  id: "fixture-smoke", event: "Air Quality Alert", headline: "Code Orange Air Quality Alert Thursday",
  description: "The Maryland Department of the Environment has issued a Code Orange Air Quality Alert Thursday for fine particulate matter from wildfire smoke.",
  severity: "Moderate", urgency: "Expected", certainty: "Likely",
  starts_at: "2026-10-08T10:00:00.000Z", ends_at: "2026-10-09T04:00:00.000Z",
  area: "Frederick County, MD", url: "https://api.weather.gov/alerts/fixture-smoke",
};

describe("TodayCard provider composition", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    providers.forecast.mockResolvedValue(FORECAST);
    providers.alerts.mockResolvedValue({ alerts: [], available: true, checkedAt: NOW.toISOString() });
    providers.air.mockResolvedValue([GOOD_AIR]);
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("Unexpected provider request"))));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("puts the real forecast condition, values, and issuance beside the reading", async () => {
    const html = await renderCard();
    expect(html).toContain("Mostly sunny");
    expect(html).toContain("72°");
    expect(html).toContain("High 76°");
    expect(html).toContain("Sunset");
    expect(html).toContain("NWS forecast · Frederick");
    expect(html).toMatch(/datetime="2026-10-08T11:35:00.000Z"/i);
    expect(html).toContain("Oct 8, 2026, 7:35 AM EDT");
    expect(html).not.toContain("10:00 AM EDT");
    expect(html).toContain("data-live-daylight");
    expect(providers.capture).toHaveBeenCalledWith(expect.objectContaining({
      snapshot: expect.objectContaining({
        dayKey: "2026-10-08",
        weather: expect.objectContaining({ temperatureF: 72, highF: 76, condition: "Mostly Sunny" }),
      }),
    }), undefined);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps every useful fact and the original issuance in the masthead density with no extra reads", async () => {
    providers.air.mockResolvedValue(null);
    const html = renderToStaticMarkup(await TodayCard({ density: "masthead" }));
    expect(html).toContain('data-weather-density="masthead"');
    expect(html.match(/<summary\b/g)).toHaveLength(1);
    expect(html.indexOf('href="/pulse?open=weather"')).toBeGreaterThan(html.indexOf("</summary>"));
    // The new single disclosure owns the measurements, routine notes and evidence.
    expect(html.slice(html.indexOf("</summary>"), html.indexOf("</details>"))).toContain("The air-quality reading is unavailable.");
    expect(html.slice(html.indexOf("</details>"))).not.toContain("The air-quality reading is unavailable.");
    const summary = html.slice(html.indexOf("<summary"), html.indexOf("</summary>"));
    expect(summary).not.toContain("Air quality");
    expect(visibleText(summary)).toContain("High 76°");
    expect(summary).toContain("data-daylight-scale");
    expect(summary.match(/<time\b/g)).toHaveLength(2);
    expect(summary).not.toMatch(/<(a|button|input|select|textarea|div)\b/);
    for (const fact of ["72°", "Mostly sunny", "NWS forecast · Frederick", "Oct 8, 2026, 7:35 AM EDT", "Sunset", "The air-quality reading is unavailable."]) {
      expect(html).toContain(fact);
    }
    expect(html).toMatch(/datetime="2026-10-08T11:35:00.000Z"/i);
    expect(html).not.toContain("10:00 AM EDT");
    expect(providers.forecast).toHaveBeenCalledTimes(1);
    expect(providers.alerts).toHaveBeenCalledTimes(1);
    expect(providers.air).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps a routine pollutant reading with its timestamp in the expanded forecast", async () => {
    const html = renderToStaticMarkup(await TodayCard({ density: "masthead" }));
    const details = html.slice(html.indexOf("</summary>"), html.indexOf("</details>"));
    const firstRead = html.slice(html.indexOf("</details>"));
    expect(visibleText(details)).toContain(AIR_READING);
    expect(details).toMatch(/data-weather-air-quality[^>]*>[^]*datetime="2026-10-08T13:00:00.000Z"/i);
    expect(html.slice(0, html.indexOf("</summary>"))).not.toContain("Air quality");
    expect(firstRead).not.toContain("PM2.5");
    expect(visibleText(html).match(/AQI 42/g)).toHaveLength(1);
    expect(html).not.toContain("The air-quality reading is unavailable.");
    expect(visibleText(await renderCard())).toContain(AIR_READING);
  });

  it("names the pollutant in sentence case and keeps an elevated category readable", async () => {
    providers.air.mockResolvedValue([
      GOOD_AIR,
      { ...GOOD_AIR, parameter: "O3", aqi: 112, category: { id: 3, name: "Unhealthy for Sensitive Groups", color: "#C58A32" } },
    ]);
    const text = visibleText(renderToStaticMarkup(await TodayCard({ density: "masthead" })));
    expect(text).toContain("Ozone is in the unhealthy for sensitive groups range (AQI 112).");
    expect(text).not.toContain("AQI 42");
  });

  it("scopes the reading to its pollutant when a smoke alert has no fresh PM2.5 observation", async () => {
    providers.alerts.mockResolvedValue({ alerts: [SMOKE_ALERT], available: true });
    providers.air.mockResolvedValue([
      { ...GOOD_AIR, parameter: "O3", aqi: 35, reportingArea: "Maryland Piedmont" },
    ]);
    const text = visibleText(renderToStaticMarkup(await TodayCard({ density: "masthead" })));
    expect(text).toContain("A Code Orange air-quality alert is in effect.");
    expect(text).toContain("Ozone is in the good range (AQI 35).");
    // One pollutant is never a verdict on the air as a whole, and the
    // unmeasured PM2.5 gets no claim at all.
    expect(text).not.toMatch(/Air quality is (good|moderate)/);
    expect(text).not.toMatch(/PM2\.5 is in/);
  });

  it("keeps a missing reading behind the forecast details while an alert leads", async () => {
    providers.alerts.mockResolvedValue({ alerts: [WARNING], available: true, checkedAt: NOW.toISOString() });
    providers.air.mockResolvedValue(null);
    const html = renderToStaticMarkup(await TodayCard({ density: "masthead" }));
    const details = html.slice(html.indexOf("</summary>"), html.indexOf("</details>"));
    expect(details).toContain("data-weather-routine-note");
    expect(details).toContain("The air-quality reading is unavailable.");
    // The first read is unchanged: the warning leads and carries no feed note.
    const firstRead = html.slice(html.indexOf("</details>"));
    expect(firstRead).toContain("Flash Flood Warning is active.");
    expect(firstRead).not.toContain("The air-quality reading is unavailable.");
    expect(html).not.toContain("data-weather-safety-note");
    expect(html).not.toContain("data-weather-air-quality");
  });

  it("keeps the masthead unavailable state honest instead of supplying a default temperature", async () => {
    providers.forecast.mockResolvedValue(null);
    const html = renderToStaticMarkup(await TodayCard({ density: "masthead" }));
    expect(html).toContain('data-weather-density="masthead"');
    expect(html).toContain('data-weather-state="unavailable"');
    expect(html).toContain("Forecast unavailable");
    expect(html).toContain('href="/pulse?open=weather"');
    expect(html).not.toContain("<details");
    expect(html).not.toContain("70°");
    expect(providers.capture).not.toHaveBeenCalled();
  });

  it.each([null, "", "not-a-date"])("does not fabricate an issuance for %s", async (asOf) => {
    providers.forecast.mockResolvedValue({ ...FORECAST, asOf });
    const html = await renderCard();
    expect(html.match(/<p data-weather-issuance[^>]*>(.*?)<\/p>/)?.[1]).toBe("Issue time unavailable");
    // The only timestamp left is the AirNow observation hour, which is not an issuance.
    expect(html.match(/datetime="[^"]+"/gi)).toEqual(['dateTime="2026-10-08T13:00:00.000Z"']);
    expect(html).not.toContain("Just updated");
    expect(html).toContain("72°");
  });

  it("keeps an older issuance visibly dated instead of advancing the render time", async () => {
    providers.forecast.mockResolvedValue({ ...FORECAST, asOf: "2026-10-07T11:35:00.000Z" });
    const html = await renderCard();
    expect(html).toContain("Oct 7, 2026, 7:35 AM EDT");
    expect(html).not.toContain("Oct 8, 2026, 10:00 AM");
  });

  it("keeps both solar times on the Frederick date after sunset and UTC midnight", async () => {
    vi.setSystemTime(new Date("2026-10-09T01:30:00Z")); // 9:30 p.m. October 8 in Frederick
    const base = FORECAST.daily[0];
    providers.forecast.mockResolvedValue({
      ...FORECAST,
      hourly: [],
      daily: [
        { ...base, startTime: "2026-10-08T22:00:00Z", endTime: "2026-10-09T10:00:00Z", temperature: 46, isDaytime: false },
        { ...base, startTime: "2026-10-09T10:00:00Z", endTime: "2026-10-09T22:00:00Z", temperature: 75 },
      ],
    });
    const card = await TodayCard({ density: "masthead" });
    expect(card.props).toMatchObject({
      highF: null, lowF: 46, sunriseTime: "7:11 AM", sunsetTime: "6:42 PM",
    });
    providers.forecast.mockResolvedValue(null);
    const withoutForecast = await TodayCard({ density: "masthead" });
    expect(withoutForecast.props).toMatchObject({
      lowF: null, highF: null, sunriseTime: card.props.sunriseTime, sunsetTime: card.props.sunsetTime,
    });
  });

  it("collapses a null forecast without inventing temperature or an offline read", async () => {
    providers.forecast.mockResolvedValue(null);
    const html = await renderCard();
    expect(html).toContain('data-weather-state="unavailable"');
    expect(html).toContain("County status");
    expect(html).not.toContain("72°");
    expect(html).not.toContain("70°");
    expect(providers.capture).not.toHaveBeenCalled();
  });

  it("preserves partial-feed notes and neutral forecast copy", async () => {
    providers.alerts.mockResolvedValue({ alerts: [], available: false });
    const html = await renderCard();
    expect(html).toContain("Mostly sunny");
    expect(html).toContain("The weather-alert feed is unavailable.");
    expect(html).not.toContain("It is clear and comfortable.");
    expect(html).toContain("NWS forecast · Frederick");
    expect(providers.capture).toHaveBeenCalledWith(expect.objectContaining({
      snapshot: expect.objectContaining({ weather: expect.objectContaining({ safetyNote: "The weather-alert feed is unavailable." }) }),
    }), undefined);
  });

  it("keeps a real warning ahead of pleasant forecast conditions", async () => {
    providers.alerts.mockResolvedValue({ alerts: [WARNING], available: true });
    providers.air.mockResolvedValue(null);
    const html = await renderCard();
    expect(html).toContain("Flash Flood Warning is active.");
    expect(html.indexOf("Flash Flood Warning is active.")).toBeLessThan(html.indexOf("72°"));
    expect(html).not.toContain("It is clear and comfortable.");
  });

  it.each([undefined, "2026-10-08T13:44:59Z"])("reports missing or stale alert checks without a forecast (%s)", async checkedAt => {
    providers.forecast.mockResolvedValue(null);
    providers.alerts.mockResolvedValue({ alerts: [], available: true, checkedAt });
    const html = renderToStaticMarkup(await TodayCard({ density: "masthead" }));
    expect(html).toContain("The weather-alert feed is unavailable.");
    expect(html).not.toContain("It is clear and comfortable.");
  });

  it("does not let a stale, successful alert feed reassure a visitor", async () => {
    providers.alerts.mockResolvedValue({
      alerts: [{ ...WARNING, ends_at: NOW.toISOString() }], available: true, checkedAt: "2026-10-08T13:44:59Z",
    });
    const html = await renderCard();
    expect(html).toContain("The weather-alert feed is unavailable.");
    expect(html).not.toContain("Flash Flood Warning is active.");
    expect(html).not.toContain("It is clear and comfortable.");
  });

  it("retains an active warning when the ordinary forecast fails", async () => {
    providers.forecast.mockResolvedValue(null);
    providers.alerts.mockResolvedValue({ alerts: [WARNING], available: true });
    const html = await renderCard();
    expect(html).toContain("Flash Flood Warning is active.");
    expect(html).toContain("The NWS forecast is briefly unavailable.");
    expect(html).toContain("The weather-alert feed is unavailable.");
    expect(html).not.toContain("70°");
    expect(html).not.toContain("High");
    expect(html).not.toContain("data-live-daylight");
  });

  it("retains fresh unhealthy measured air without manufacturing forecast values", async () => {
    providers.forecast.mockResolvedValue(null);
    providers.air.mockResolvedValue([{ ...GOOD_AIR, aqi: 151, category: { id: 4, name: "Unhealthy", color: "#A02929" } }]);
    const html = await renderCard();
    expect(html).toContain("The air is unhealthy right now.");
    expect(html).not.toContain("70°");
    expect(html).not.toContain("It is clear and comfortable.");
  });

  it("does not let a stale air observation authorize reassuring weather copy", async () => {
    providers.air.mockResolvedValue([{ ...GOOD_AIR, dateObserved: "2026-10-07" }]);
    const html = await renderCard();
    expect(html).toContain("The air-quality reading is unavailable.");
    expect(html).toContain("Mostly sunny");
    expect(html).not.toContain("It is clear and comfortable.");
    // A stale number is not evidence of the air right now.
    expect(html).not.toContain("data-weather-air-quality");
    expect(html).not.toContain("AQI 42");
  });

  it("starts all three reads together and bounds a stalled provider at the existing deadline", async () => {
    providers.air.mockReturnValue(new Promise(() => {}));
    let settled = false;
    const pending = renderCard().then((html) => { settled = true; return html; });
    expect(providers.forecast).toHaveBeenCalledTimes(1);
    expect(providers.alerts).toHaveBeenCalledTimes(1);
    expect(providers.air).toHaveBeenCalledWith(expect.anything(), { deadlineMs: TODAY_SAFETY_GLANCE_DEADLINE_MS });
    await vi.advanceTimersByTimeAsync(TODAY_SAFETY_GLANCE_DEADLINE_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const html = await pending;
    expect(html).toContain("The air-quality reading is unavailable.");
    expect(html).toContain("72°");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("bounds a total provider stall without inventing a reading", async () => {
    providers.forecast.mockReturnValue(new Promise(() => {}));
    providers.alerts.mockReturnValue(new Promise(() => {}));
    providers.air.mockReturnValue(new Promise(() => {}));
    const pending = renderCard();
    await vi.advanceTimersByTimeAsync(TODAY_SAFETY_GLANCE_DEADLINE_MS);
    const html = await pending;
    expect(html).toContain('data-weather-state="unavailable"');
    expect(providers.capture).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });


  it("keeps the masthead useful on a total stall, with one weather route and no all-clear", async () => {
    const stalled = new Promise(() => {});
    providers.forecast.mockReturnValue(stalled);
    providers.alerts.mockReturnValue(stalled);
    providers.air.mockReturnValue(stalled);
    const pending = TodayCard({ density: "masthead" });
    await vi.advanceTimersByTimeAsync(TODAY_SAFETY_GLANCE_DEADLINE_MS);
    const html = renderToStaticMarkup(await pending);
    expect(html).toContain('data-weather-state="unavailable"');
    expect(html).toContain("Weather-alert and air-quality checks are unavailable.");
    expect(html).toContain('role="status"');
    expect(html.match(/href="\/pulse\?open=weather"/g)).toHaveLength(1);
    expect(html).toContain("Sunrise");
    expect(html).toContain("Sunset");
    expect(html).not.toMatch(/pending|Loading|Checking|°/);
    expect(providers.capture).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("shows an unhealthy reading and a missing alert feed independently", async () => {
    providers.alerts.mockResolvedValue({ alerts: [], available: false });
    providers.air.mockResolvedValue([{ ...GOOD_AIR, aqi: 151, category: { ...GOOD_AIR.category, id: 4, name: "Unhealthy" } }]);
    const html = renderToStaticMarkup(await TodayCard({ density: "masthead" }));
    const outside = html.slice(html.indexOf("</details>"));
    expect(outside).toContain("The air is unhealthy right now.");
    expect(outside).toContain("The weather-alert feed is unavailable.");
    expect(outside).toContain('aria-live="polite"');
    expect(fetch).not.toHaveBeenCalled();
  });

  it("prints a reading without inventing its observation time", () => {
    const html = renderToStaticMarkup(createElement(TodayWeatherView, {
      density: "masthead", headline: "Mostly sunny", condition: "Mostly sunny", temperatureF: 72,
      highF: 76, sun: null, variant: "Sun", forecastAvailable: true, issuedAt: null, safetyNote: null,
      airQuality: { aqi: 58, category: "Moderate", parameter: "PM2.5", observedAt: null },
    }));
    expect(visibleText(html)).toContain("PM2.5 is in the moderate range (AQI 58).");
    expect(html).not.toContain("The AirNow reading is from");
    expect(html).not.toMatch(/datetime=/i);
  });

  it("retains live daylight when the forecast high is present without a sun label", () => {
    const html = renderToStaticMarkup(createElement(TodayWeatherView, {
      headline: "Mostly sunny", condition: "Mostly sunny", temperatureF: 72,
      highF: 76, sun: null, variant: "Sun", forecastAvailable: true,
      issuedAt: FORECAST.asOf, safetyNote: null,
      daylight: createElement("span", null, " · 5h 40m of daylight left"),
    }));
    expect(html).toContain("High 76°");
    expect(html).toContain("5h 40m of daylight left");
  });

});

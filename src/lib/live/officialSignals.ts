import "server-only";

import { unstable_cache } from "next/cache";
import { cache } from "react";
import {
  CIVIC_ALERT_MAX_CHECK_AGE_MS,
  getOfficialCivicAlertsResult,
  OFFICIAL_CIVIC_ALERT_FEEDS,
  readOfficialCivicAlertFeed,
  type OfficialCivicAlertsResult,
} from "@/lib/integrations/official-alert-feeds";
import { createSingleFlight } from "@/lib/single-flight";
import {
  getNwsLocalStormReportsResult,
  type NwsLocalStormReportsResult,
} from "@/lib/integrations/nws-local-storm-reports";
import {
  getNowCoastLightningResult,
  type NowCoastLightningResult,
} from "@/lib/integrations/nowcoast-lightning";

export type OfficialSignalsSnapshot = {
  generatedAt: string;
  civic: OfficialCivicAlertsResult;
  stormReports: NwsLocalStormReportsResult;
  lightning: NowCoastLightningResult;
  summary: {
    activeCivicAlerts: number;
    recentStormReports: number;
    coverage: "complete" | "partial";
    unavailable: string[];
  };
};

type CivicFeedReadResult = Awaited<ReturnType<typeof readOfficialCivicAlertFeed>>;

function isCivicReadCurrent(result: CivicFeedReadResult | undefined, nowMs = Date.now()): result is CivicFeedReadResult {
  if (!result?.parsed.valid) return false;
  const age = nowMs - Date.parse(result.checkedAt);
  return Number.isFinite(age) && age >= 0 && age < CIVIC_ALERT_MAX_CHECK_AGE_MS;
}

const civicRefreshFlight = createSingleFlight<string, CivicFeedReadResult>();
const lastCurrentCivicRead = new Map<string, CivicFeedReadResult>();

// The four alert categories can fail independently. Cache successful
// checks separately so an outage cannot replace healthy evidence with emptiness.
const civicReaders = new Map(OFFICIAL_CIVIC_ALERT_FEEDS.map((feed) => {
  const cachedRead = unstable_cache(
    () => readOfficialCivicAlertFeed(feed, { deadlineMs: 4_500 }),
    ["official-civic-category-v2", feed.id, feed.url],
    { revalidate: 300, tags: ["official-civic-alerts"] },
  );
  return [
    feed.id,
    async (): Promise<CivicFeedReadResult> => {
      const retained = lastCurrentCivicRead.get(feed.id);
      let cached: CivicFeedReadResult;
      try {
        cached = await cachedRead();
      } catch (error) {
        if (isCivicReadCurrent(retained)) return retained;
        throw error;
      }
      const afterMs = Date.now();
      if (isCivicReadCurrent(cached, afterMs)) {
        if (!isCivicReadCurrent(retained, afterMs) || Date.parse(cached.checkedAt) >= Date.parse(retained.checkedAt)) {
          lastCurrentCivicRead.set(feed.id, cached);
        }
        return lastCurrentCivicRead.get(feed.id)!;
      }
      if (isCivicReadCurrent(retained, afterMs)) {
        return retained;
      }
      // Bypass expired stale-while-revalidate entries after a quiet stretch
      // so healthy City/County alert feeds are not reported stale.
      return civicRefreshFlight(feed.id, async () => {
        const fresh = await readOfficialCivicAlertFeed(feed, { deadlineMs: 4_500 }).catch(() => null);
        if (fresh && isCivicReadCurrent(fresh)) {
          lastCurrentCivicRead.set(feed.id, fresh);
          return fresh;
        }
        return cached;
      });
    },
  ] as const;
}));

async function loadStormReports(): Promise<NwsLocalStormReportsResult> {
  return getNwsLocalStormReportsResult({
    deadlineMs: 3_200,
    revalidateSeconds: 600,
    maxProducts: 12,
  });
}

async function loadLightning(): Promise<NowCoastLightningResult> {
  return getNowCoastLightningResult({
    deadlineMs: 2_800,
    revalidateSeconds: 900,
  });
}

const getCachedStormReports = unstable_cache(
  loadStormReports,
  ["official-storm-reports-v1", process.env.VERCEL_GIT_COMMIT_SHA ?? "dev"],
  { revalidate: 600, tags: ["official-storm-reports"] },
);

const getCachedLightning = unstable_cache(
  loadLightning,
  ["official-lightning-v1", process.env.VERCEL_GIT_COMMIT_SHA ?? "dev"],
  { revalidate: 900, tags: ["official-lightning"] },
);

const getOfficialCivicAlertsForRequest = cache(
  () => getOfficialCivicAlertsResult({}, (feed) => civicReaders.get(feed.id)!()),
);
const getStormReportsForRequest = cache(getCachedStormReports);
const getLightningForRequest = cache(getCachedLightning);

export function getOfficialCivicAlertsSnapshot(): Promise<OfficialCivicAlertsResult> {
  return getOfficialCivicAlertsForRequest();
}

export function getOfficialStormReportsSnapshot(): Promise<NwsLocalStormReportsResult> {
  return getStormReportsForRequest();
}

export function getOfficialLightningSnapshot(): Promise<NowCoastLightningResult> {
  return getLightningForRequest();
}

async function loadOfficialSignals(): Promise<OfficialSignalsSnapshot> {
  const [civic, stormReports, lightning] = await Promise.all([
    getOfficialCivicAlertsSnapshot(),
    getOfficialStormReportsSnapshot(),
    getOfficialLightningSnapshot(),
  ]);
  const generatedAt = new Date().toISOString();
  const unavailable = [
    ...(!civic.available ? ["City and County alert feeds"] : []),
    ...(!stormReports.available ? ["NWS local storm reports"] : []),
    ...(!lightning.available || lightning.stale
      ? ["NOAA lightning density"]
      : []),
  ];

  return {
    generatedAt,
    civic,
    stormReports,
    lightning,
    summary: {
      activeCivicAlerts: civic.alerts.length,
      recentStormReports: stormReports.reports.filter(
        (report) => report.state === "recent",
      ).length,
      coverage: unavailable.length === 0 && !civic.degraded && !stormReports.degraded
        ? "complete"
        : "partial",
      unavailable,
    },
  };
}

const getOfficialSignalsForRequest = cache(loadOfficialSignals);

export function getOfficialSignalsSnapshot(): Promise<OfficialSignalsSnapshot> {
  return getOfficialSignalsForRequest();
}

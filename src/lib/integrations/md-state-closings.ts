/**
 * State of Maryland MD iMAP State Closings service, filtered to Frederick County.
 *
 * Publishes official Maryland executive-branch weather release, liberal leave,
 * and state office closure status by county (24 Maryland jurisdictions).
 */

export const MD_STATE_CLOSINGS_SERVICE_URL =
  "https://mdgeodata.md.gov/appdata/rest/services/StateClosings/MD_StateClosings/MapServer/0/query";

export const MD_STATE_CLOSINGS_INFO_URL =
  "https://dbm.maryland.gov/employees/Pages/WeatherRel.aspx";

export type MarylandStateClosingStatus = {
  county: string;
  active: boolean;
  alertLabel: string;
  title: string | null;
  description: string | null;
  expires: string | null;
  url: string;
  checkedAt: string;
  available: boolean;
};

type RawFeature = {
  attributes?: Record<string, unknown>;
};

function clean(value: unknown, maxLength = 300): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/\s+/g, " ").trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

function readAttr(attrs: Record<string, unknown>, suffix: string): unknown {
  if (suffix in attrs) return attrs[suffix];
  const lower = suffix.toLowerCase();
  for (const [key, val] of Object.entries(attrs)) {
    if (key.toLowerCase().endsWith(`.${lower}`) || key.toLowerCase() === lower) {
      return val;
    }
  }
  return undefined;
}

export function normalizeMarylandStateClosings(
  raw: unknown,
  checkedAt = new Date(),
): MarylandStateClosingStatus {
  const unavailable: MarylandStateClosingStatus = {
    county: "Frederick",
    active: false,
    alertLabel: "Unavailable",
    title: null,
    description: null,
    expires: null,
    url: MD_STATE_CLOSINGS_INFO_URL,
    checkedAt: checkedAt.toISOString(),
    available: false,
  };

  if (!raw || typeof raw !== "object") return unavailable;
  const features = (raw as { features?: unknown }).features;
  if (!Array.isArray(features)) return unavailable;

  const frederick = (features as RawFeature[]).find((feature) => {
    const attrs = feature?.attributes;
    if (!attrs || typeof attrs !== "object") return false;
    const county =
      clean(attrs["SDE.StateClosures.county"]) ??
      clean(attrs["SDE.CountyAlerts.County"]) ??
      clean(readAttr(attrs, "county"));
    return county?.toLowerCase() === "frederick";
  });

  if (!frederick?.attributes) return unavailable;
  const attrs = frederick.attributes;

  const closureActive = clean(attrs["SDE.StateClosures.Active"]);
  const countyAlertActive = clean(attrs["SDE.CountyAlerts.Active"]);
  const alertText =
    clean(attrs["SDE.CountyAlerts.Alert"]) ??
    clean(attrs["SDE.StateClosures.Title"]) ??
    "NO ALERTS";
  const title = clean(attrs["SDE.StateClosures.Title"]);
  const description = clean(attrs["SDE.StateClosures.Description"]);
  const expires =
    clean(attrs["SDE.StateClosures.Expires"]) ??
    clean(attrs["SDE.CountyAlerts.Expires"]);
  const url =
    clean(attrs["SDE.StateClosures.URL"]) ??
    clean(attrs["SDE.CountyAlerts.URL"]) ??
    MD_STATE_CLOSINGS_INFO_URL;

  const activeFlag =
    /^(?:yes|true|1|active)$/i.test(closureActive ?? "") ||
    /^(?:yes|true|1|active)$/i.test(countyAlertActive ?? "");
  const isNoAlerts = /^no\s+alerts?$/i.test(alertText);
  const active = activeFlag && !isNoAlerts;

  return {
    county: "Frederick",
    active,
    alertLabel: active ? title ?? alertText : "Normal operations",
    title,
    description,
    expires,
    url: /^https?:\/\//i.test(url) ? url : MD_STATE_CLOSINGS_INFO_URL,
    checkedAt: checkedAt.toISOString(),
    available: true,
  };
}

export async function getMarylandStateClosingsFrederick(
  deadlineMs = 2_500,
): Promise<MarylandStateClosingStatus> {
  const checkedAt = new Date();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deadlineMs);
  try {
    const url = new URL(MD_STATE_CLOSINGS_SERVICE_URL);
    url.searchParams.set("where", "1=1");
    url.searchParams.set("outFields", "*");
    url.searchParams.set("returnGeometry", "false");
    url.searchParams.set("f", "json");

    const res = await fetch(url.toString(), {
      headers: {
        Accept: "application/json",
        "User-Agent": "FrederickRadius/1.0 (+https://frederickradius.app)",
      },
      signal: controller.signal,
      next: { revalidate: 300 },
    });
    if (!res.ok) {
      return normalizeMarylandStateClosings(null, checkedAt);
    }
    const payload: unknown = await res.json().catch(() => null);
    return normalizeMarylandStateClosings(payload, checkedAt);
  } catch {
    return normalizeMarylandStateClosings(null, checkedAt);
  } finally {
    clearTimeout(timer);
  }
}

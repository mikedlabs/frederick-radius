/**
 * NOAA Aviation Weather Center METAR observations for Frederick Municipal
 * Airport (KFDK). Public-domain US federal station telemetry providing real
 * local visibility, barometric pressure, dewpoint, wind, and sky ceiling.
 */

export const KFDK_METAR_API_URL =
  "https://aviationweather.gov/api/data/metar?ids=KFDK&format=json&hours=2";

export const KFDK_METAR_SOURCE_URL =
  "https://aviationweather.gov/data/metar/?ids=KFDK";

export type KfdkMetarObservation = {
  stationId: "KFDK";
  stationName: string;
  observedAt: string;
  tempF: number | null;
  dewpointF: number | null;
  windMph: number | null;
  windDirection: string | null;
  visibilityMiles: string | null;
  pressureInHg: number | null;
  skyCover: string | null;
  flightCategory: string | null;
  sourceUrl: typeof KFDK_METAR_SOURCE_URL;
};

type RawMetar = {
  icaoId?: unknown;
  name?: unknown;
  reportTime?: unknown;
  obsTime?: unknown;
  temp?: unknown;
  dewp?: unknown;
  wdir?: unknown;
  wspd?: unknown;
  visib?: unknown;
  altim?: unknown;
  cover?: unknown;
  fltCat?: unknown;
};

const COMPASS_POINTS = [
  "N",
  "NE",
  "E",
  "SE",
  "S",
  "SW",
  "W",
  "NW",
] as const;

const COVER_LABELS: Record<string, string> = {
  CLR: "Clear",
  SKC: "Clear",
  FEW: "Few clouds",
  SCT: "Scattered clouds",
  BKN: "Mostly cloudy",
  OVC: "Overcast",
  OVX: "Obscured",
};

function finite(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function cToF(c: number): number {
  return Math.round((c * 9) / 5 + 32);
}

function knotsToMph(kt: number): number {
  return Math.round(kt * 1.15078);
}

function compassFromDegrees(deg: number): string {
  const normalized = ((deg % 360) + 360) % 360;
  return COMPASS_POINTS[Math.round(normalized / 45) % 8];
}

function formatVisibility(raw: unknown): string | null {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return `${raw} mi`;
  }
  if (typeof raw === "string" && raw.trim()) {
    const clean = raw.trim();
    return clean.endsWith("mi") ? clean : `${clean} mi`;
  }
  return null;
}

function parseObservedIso(row: RawMetar): string | null {
  if (typeof row.reportTime === "string") {
    const ms = Date.parse(row.reportTime);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  const obsSec = finite(row.obsTime);
  if (obsSec !== null && obsSec > 1_000_000_000) {
    return new Date(obsSec * 1_000).toISOString();
  }
  return null;
}

export function normalizeKfdkMetarPayload(
  raw: unknown,
): KfdkMetarObservation | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const rows = raw.filter(
    (item): item is RawMetar =>
      Boolean(item) &&
      typeof item === "object" &&
      String((item as RawMetar).icaoId ?? "").toUpperCase() === "KFDK",
  );
  if (rows.length === 0) return null;

  rows.sort((a, b) => {
    const ta = Date.parse(parseObservedIso(a) ?? "") || 0;
    const tb = Date.parse(parseObservedIso(b) ?? "") || 0;
    return tb - ta;
  });

  const latest = rows[0];
  const observedAt = parseObservedIso(latest);
  if (!observedAt) return null;

  const tempC = finite(latest.temp);
  const dewpC = finite(latest.dewp);
  const wspdKt = finite(latest.wspd);
  const wdirDeg = finite(latest.wdir);
  const altimHpa = finite(latest.altim);
  const coverCode =
    typeof latest.cover === "string" ? latest.cover.trim().toUpperCase() : "";
  const fltCat =
    typeof latest.fltCat === "string" && latest.fltCat.trim()
      ? latest.fltCat.trim().toUpperCase()
      : null;

  return {
    stationId: "KFDK",
    stationName: "Frederick Municipal Airport",
    observedAt,
    tempF: tempC !== null ? cToF(tempC) : null,
    dewpointF: dewpC !== null ? cToF(dewpC) : null,
    windMph: wspdKt !== null ? knotsToMph(wspdKt) : null,
    windDirection:
      wdirDeg !== null
        ? compassFromDegrees(wdirDeg)
        : typeof latest.wdir === "string" && latest.wdir.trim().toUpperCase() === "VRB"
          ? "Variable"
          : null,
    visibilityMiles: formatVisibility(latest.visib),
    pressureInHg:
      altimHpa !== null && altimHpa > 850 && altimHpa < 1100
        ? Math.round(altimHpa * 0.02952998 * 100) / 100
        : null,
    skyCover: COVER_LABELS[coverCode] ?? (coverCode || null),
    flightCategory: fltCat,
    sourceUrl: KFDK_METAR_SOURCE_URL,
  };
}

/**
 * Fetch the latest METAR observation from Frederick Municipal Airport (KFDK).
 * Cached for 10 minutes and bounded by a strict abort deadline.
 */
export async function getKfdkMetar(
  deadlineMs = 2_500,
): Promise<KfdkMetarObservation | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deadlineMs);
  try {
    const res = await fetch(KFDK_METAR_API_URL, {
      headers: {
        Accept: "application/json",
        "User-Agent": "FrederickRadius/1.0 (+https://frederickradius.app)",
      },
      signal: controller.signal,
      next: { revalidate: 600 },
    });
    if (!res.ok) return null;
    const payload: unknown = await res.json().catch(() => null);
    return normalizeKfdkMetarPayload(payload);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Official US EPA Envirofacts daily UV Index forecast for Frederick (21701).
 *
 * Uses the live `getEnvirofactsUVDAILY` endpoint (the legacy `getEnvirofacts/UV`
 * path returns 404). Fails soft to null so weather surfaces stay resilient.
 */

export const EPA_UV_DAILY_URL =
  "https://data.epa.gov/efservice/getEnvirofactsUVDAILY/ZIP/21701/JSON";

export const EPA_UV_INFO_URL = "https://www.epa.gov/sunsafety/uv-index-scale-0";

export type EpaUvCategory =
  | "Low"
  | "Moderate"
  | "High"
  | "Very high"
  | "Extreme";

export type EpaUvReading = {
  uvIndex: number;
  category: EpaUvCategory;
  uvAlert: boolean;
  date: string | null;
  zipCode: string;
  sourceUrl: typeof EPA_UV_INFO_URL;
};

type RawEpaUvRow = {
  ZIP_CODE?: unknown;
  UV_INDEX?: unknown;
  UV_ALERT?: unknown;
  DATE?: unknown;
};

export function classifyUvIndex(uvIndex: number): EpaUvCategory {
  if (uvIndex >= 11) return "Extreme";
  if (uvIndex >= 8) return "Very high";
  if (uvIndex >= 6) return "High";
  if (uvIndex >= 3) return "Moderate";
  return "Low";
}

export function normalizeEpaUvPayload(raw: unknown): EpaUvReading | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const first = raw[0] as RawEpaUvRow | null;
  if (!first || typeof first !== "object") return null;
  const parsed = Number(first.UV_INDEX);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 20) return null;
  const uvIndex = Math.round(parsed);
  const uvAlert = String(first.UV_ALERT ?? "0").trim() === "1";
  const date =
    typeof first.DATE === "string" && first.DATE.trim()
      ? first.DATE.trim()
      : null;
  const zipCode =
    first.ZIP_CODE != null && String(first.ZIP_CODE).trim()
      ? String(first.ZIP_CODE).trim()
      : "21701";
  return {
    uvIndex,
    category: classifyUvIndex(uvIndex),
    uvAlert,
    date,
    zipCode,
    sourceUrl: EPA_UV_INFO_URL,
  };
}

/**
 * Fetch the full EPA UV reading for Frederick (21701). Caches for 1 hour.
 */
export async function getEPAUVReading(
  deadlineMs = 2_500,
): Promise<EpaUvReading | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deadlineMs);
  try {
    const res = await fetch(EPA_UV_DAILY_URL, {
      headers: {
        Accept: "application/json",
        "User-Agent": "FrederickRadius/1.0 (+https://frederickradius.app)",
      },
      signal: controller.signal,
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;
    const data: unknown = await res.json().catch(() => null);
    return normalizeEpaUvPayload(data);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch the EPA UV Index number for Frederick (21701). Caches for 1 hour.
 */
export async function getEPAUVIndex(): Promise<number | null> {
  const reading = await getEPAUVReading();
  return reading ? reading.uvIndex : null;
}

/**
 * Live "My Address" civic services lookup for Frederick County, Maryland.
 *
 * Runs bounded, live spatial-intersect queries directly against official
 * Frederick County GIS and City of Frederick SpiresGIS services. No county
 * datasets are copied or mirrored into the repo.
 *
 * Returns:
 *  - Curbside Recycling Zone & Pickup Day (Frederick County Solid Waste GIS)
 *  - Assigned FCPS Elementary, Middle, and High Schools (FCPS School Districts)
 *  - Election Precinct, Polling Place, County Council, MD Legislative & US Congressional Districts
 *  - City of Frederick Neighborhood Advisory Council (NAC), Bulk Trash Week & Council District (when inside City limits)
 */
import type { LngLat } from "@/lib/geo";

export const FC_RECYCLE_LAYER_URL =
  "https://fcgis.frederickcountymd.gov/server_pub/rest/services/SolidWasteAndRecycling/Recycle/MapServer/0/query";

export const FC_SCHOOLS_BASE_URL =
  "https://fcgis.frederickcountymd.gov/server_pub/rest/services/PublicSchools/SchoolDistricts/MapServer";

export const FC_ELECTIONS_LAYER_URL =
  "https://fcgis.frederickcountymd.gov/server_pub/rest/services/Elections/Elections/MapServer/8/query";

export const COF_POLITICAL_BASE_URL =
  "https://spires.cityoffrederick.com/arcgis/rest/services/Political/MapServer";

export type CivicSchoolAssignment = {
  level: "elementary" | "middle" | "high";
  name: string;
  address: string | null;
  phone: string | null;
  website: string | null;
};

export type CivicRecyclingInfo = {
  label: string;
  day: string | null;
  pickupCode: string | null;
  color: string | null;
  sourceUrl: string;
};

export type CivicVotingInfo = {
  precinct: string | null;
  electionDistrict: string | null;
  pollingPlace: string | null;
  pollingAddress: string | null;
  countyCouncilDistrict: string | null;
  legislativeDistrict: string | null;
  congressionalDistrict: string | null;
  sourceUrl: string;
};

export type CivicCityJurisdictionInfo = {
  inCityLimits: boolean;
  councilDistrict: string | null;
  nac: string | null;
  bulkTrashWeek: string | null;
  sourceUrl: string;
};

export type MyAddressCivicReport = {
  coords: LngLat;
  label: string | null;
  checkedAt: string;
  recycling: CivicRecyclingInfo | null;
  schools: CivicSchoolAssignment[];
  voting: CivicVotingInfo | null;
  city: CivicCityJurisdictionInfo;
};

type RawAttrs = Record<string, unknown>;

function clean(value: unknown, maxLength = 160): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).replace(/\s+/g, " ").trim();
  return text ? text.slice(0, maxLength) : null;
}

function cleanUrl(value: unknown): string | null {
  const text = clean(value, 260);
  if (!text) return null;
  return /^https?:\/\//i.test(text) ? text : null;
}

function pointQueryUrl(
  endpoint: string,
  coords: LngLat,
  outFields: string,
): string {
  const url = new URL(endpoint);
  url.searchParams.set("geometry", `${coords.lng},${coords.lat}`);
  url.searchParams.set("geometryType", "esriGeometryPoint");
  url.searchParams.set("inSR", "4326");
  url.searchParams.set("spatialRel", "esriSpatialRelIntersects");
  url.searchParams.set("outFields", outFields);
  url.searchParams.set("returnGeometry", "false");
  url.searchParams.set("resultRecordCount", "1");
  url.searchParams.set("f", "json");
  return url.toString();
}

async function fetchFirstAttrs(
  endpoint: string,
  coords: LngLat,
  outFields: string,
  signal: AbortSignal,
): Promise<RawAttrs | null> {
  try {
    const res = await fetch(pointQueryUrl(endpoint, coords, outFields), {
      headers: {
        Accept: "application/json",
        "User-Agent": "FrederickRadius/1.0 (+https://frederickradius.app)",
      },
      signal,
      next: { revalidate: 86_400 },
    });
    if (!res.ok) return null;
    const payload = (await res.json().catch(() => null)) as
      | { features?: Array<{ attributes?: RawAttrs }> }
      | null;
    const attrs = payload?.features?.[0]?.attributes;
    return attrs && typeof attrs === "object" ? attrs : null;
  } catch {
    return null;
  }
}

export function normalizeRecyclingAttrs(
  attrs: RawAttrs | null,
): CivicRecyclingInfo | null {
  if (!attrs) return null;
  const label = clean(attrs.LABEL, 80) ?? clean(attrs.Day, 40);
  if (!label) return null;
  return {
    label,
    day: clean(attrs.Day, 40),
    pickupCode: clean(attrs.PICKUP, 24),
    color: clean(attrs.Color, 24),
    sourceUrl: "https://www.frederickcountymd.gov/1764/Recycling",
  };
}

export function normalizeSchoolAttrs(
  level: CivicSchoolAssignment["level"],
  attrs: RawAttrs | null,
): CivicSchoolAssignment | null {
  if (!attrs) return null;
  const name = clean(attrs.SCHOOL_1, 120) ?? clean(attrs.SCHOOL, 120);
  if (!name) return null;
  const street = clean(attrs.ADDRESS, 120);
  const city = clean(attrs.CITY, 60);
  const address =
    street && city ? `${street}, ${city}` : street ?? city ?? null;
  return {
    level,
    name,
    address,
    phone: clean(attrs.TEL_NO, 32),
    website: cleanUrl(attrs.WEB_ADD),
  };
}

export function normalizeVotingAttrs(
  attrs: RawAttrs | null,
): CivicVotingInfo | null {
  if (!attrs) return null;
  const precinct = clean(attrs.PRECINCT, 32);
  const pollingPlace = clean(attrs.POLL_NAME, 120);
  const council = clean(attrs.COUNCIL_DIST, 16);
  const legislative = clean(attrs.LEGIS_DIST, 16);
  const congressional = clean(attrs.CONG_DIST, 16);
  if (!precinct && !pollingPlace && !council && !legislative && !congressional) {
    return null;
  }
  const pollStreet = clean(attrs.POLL_ADDRE, 120);
  const pollCity = clean(attrs.CITY, 60);
  const pollZip = clean(attrs.ZIP_CODE, 16);
  const pollingAddress = [pollStreet, pollCity, pollZip]
    .filter(Boolean)
    .join(", ") || null;

  return {
    precinct,
    electionDistrict: clean(attrs.ED_NAME, 80),
    pollingPlace,
    pollingAddress,
    countyCouncilDistrict: council,
    legislativeDistrict: legislative,
    congressionalDistrict: congressional,
    sourceUrl: "https://www.frederickcountymd.gov/1198/Board-of-Elections",
  };
}

export function normalizeCityJurisdictionAttrs(
  councilAttrs: RawAttrs | null,
  nacAttrs: RawAttrs | null,
): CivicCityJurisdictionInfo {
  const councilDistrict = clean(councilAttrs?.DISTRICT, 24);
  const nac = clean(nacAttrs?.NAC, 24);
  const bulkTrashWeek = clean(nacAttrs?.TRASH_WEEK, 24);
  return {
    inCityLimits: Boolean(councilDistrict || nac),
    councilDistrict,
    nac,
    bulkTrashWeek,
    sourceUrl: "https://www.cityoffrederickmd.gov/220/Refuse-Recycling",
  };
}

export async function lookupMyAddressCivic(
  coords: LngLat,
  {
    label = null,
    deadlineMs = 4_000,
  }: { label?: string | null; deadlineMs?: number } = {},
): Promise<MyAddressCivicReport> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deadlineMs);
  try {
    const [
      recycleAttrs,
      elemAttrs,
      middleAttrs,
      highAttrs,
      electionsAttrs,
      cityCouncilAttrs,
      cityNacAttrs,
    ] = await Promise.all([
      fetchFirstAttrs(
        FC_RECYCLE_LAYER_URL,
        coords,
        "LABEL,Day,PICKUP,Color",
        controller.signal,
      ),
      fetchFirstAttrs(
        `${FC_SCHOOLS_BASE_URL}/0/query`,
        coords,
        "SCHOOL_1,ADDRESS,CITY,TEL_NO,WEB_ADD",
        controller.signal,
      ),
      fetchFirstAttrs(
        `${FC_SCHOOLS_BASE_URL}/1/query`,
        coords,
        "SCHOOL,ADDRESS,CITY,TEL_NO,WEB_ADD",
        controller.signal,
      ),
      fetchFirstAttrs(
        `${FC_SCHOOLS_BASE_URL}/2/query`,
        coords,
        "SCHOOL,ADDRESS,CITY,TEL_NO,WEB_ADD",
        controller.signal,
      ),
      fetchFirstAttrs(
        FC_ELECTIONS_LAYER_URL,
        coords,
        "PRECINCT,ED_NAME,POLL_NAME,POLL_ADDRE,CITY,ZIP_CODE,COUNCIL_DIST,LEGIS_DIST,CONG_DIST",
        controller.signal,
      ),
      fetchFirstAttrs(
        `${COF_POLITICAL_BASE_URL}/1/query`,
        coords,
        "DISTRICT",
        controller.signal,
      ),
      fetchFirstAttrs(
        `${COF_POLITICAL_BASE_URL}/2/query`,
        coords,
        "NAC,TRASH_WEEK",
        controller.signal,
      ),
    ]);

    const schools = [
      normalizeSchoolAttrs("elementary", elemAttrs),
      normalizeSchoolAttrs("middle", middleAttrs),
      normalizeSchoolAttrs("high", highAttrs),
    ].filter((row): row is CivicSchoolAssignment => row !== null);

    return {
      coords,
      label,
      checkedAt: new Date().toISOString(),
      recycling: normalizeRecyclingAttrs(recycleAttrs),
      schools,
      voting: normalizeVotingAttrs(electionsAttrs),
      city: normalizeCityJurisdictionAttrs(cityCouncilAttrs, cityNacAttrs),
    };
  } finally {
    clearTimeout(timer);
  }
}

import { createHash } from "node:crypto";
import type { DayOfWeek, Hours, HoursWindow } from "../../src/data/places";
import { WEEKDAYS } from "../../src/lib/official-hours";
import { mayPublishVisitabilityHours } from "../../src/lib/hours-visitability";
import { easternDayKey } from "../../src/lib/tz";
import { websiteHoursExpiry, type WebsiteHoursRecord } from "../../src/lib/website-hours";

export type PlaceIdentityCandidate = {
  slug: string;
  name: string;
  address?: string;
  municipality?: string;
  phone?: string;
  website?: string;
};

export type WebsiteFetchReceipt = {
  url: string;
  html: string;
  observedAt: string;
};

const FULL_DAY_MAP: Record<string, DayOfWeek> = {
  monday: "mon",
  mondays: "mon",
  mon: "mon",
  mo: "mon",
  m: "mon",
  tuesday: "tue",
  tuesdays: "tue",
  tues: "tue",
  tue: "tue",
  tu: "tue",
  wednesday: "wed",
  wednesdays: "wed",
  wed: "wed",
  we: "wed",
  w: "wed",
  thursday: "thu",
  thursdays: "thu",
  thurs: "thu",
  thur: "thu",
  thu: "thu",
  th: "thu",
  friday: "fri",
  fridays: "fri",
  fri: "fri",
  fr: "fri",
  f: "fri",
  saturday: "sat",
  saturdays: "sat",
  sat: "sat",
  sa: "sat",
  sunday: "sun",
  sundays: "sun",
  sun: "sun",
  su: "sun",
};

const compact = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
const phoneDigits = (value: string) => value.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");

const normalizeHost = (rawUrl: string): string | null => {
  try {
    const parsed = new URL(rawUrl);
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
    return parsed.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
};

const registrableDomain = (host: string | null): string | null => {
  if (!host) return null;
  const parts = host.split(".").filter(Boolean);
  if (parts.length < 2) return null;
  // Preserve multi-part public suffixes like .md.us or .co.uk if present.
  const lastTwo = parts.slice(-2).join(".");
  if (parts.length >= 3 && /^(?:co\.uk|md\.us|gov\.uk|org\.uk|com\.au)$/.test(lastTwo)) {
    return parts.slice(-3).join(".");
  }
  return lastTwo;
};

function hostsBelongToSameOrg(placeHost: string | null, receiptHost: string | null): boolean {
  if (!placeHost || !receiptHost) return false;
  if (placeHost === receiptHost) return true;
  const a = registrableDomain(placeHost);
  const b = registrableDomain(receiptHost);
  return Boolean(a && b && a === b);
}

const AGGREGATOR_DOMAINS = new Set([
  "facebook.com",
  "instagram.com",
  "twitter.com",
  "x.com",
  "yelp.com",
  "tripadvisor.com",
  "google.com",
  "goo.gl",
  "yellowpages.com",
  "mapquest.com",
  "foursquare.com",
  "linkedin.com",
  "youtube.com",
  "tiktok.com",
]);

function isAllowedReceiptHost(placeHost: string | null, receiptHost: string | null): boolean {
  if (!placeHost || !receiptHost) return false;
  if (hostsBelongToSameOrg(placeHost, receiptHost)) return true;
  const root = registrableDomain(receiptHost);
  if (!root || AGGREGATOR_DOMAINS.has(root)) return false;
  return true;
}

function normalizeClock(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw
    .trim()
    .replace(/\./g, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
  if (trimmed === "noon") return "12:00";
  if (trimmed === "midnight") return "23:59";
  const h24 = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (h24) {
    const hh = Number(h24[1]);
    const mm = Number(h24[2]);
    if (hh === 24 && mm === 0) return "23:59";
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    }
    return null;
  }
  const h12 = trimmed.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i);
  if (h12) {
    const hh = Number(h12[1]);
    const mm = Number(h12[2] ?? "0");
    if (hh < 1 || hh > 12 || mm > 59) return null;
    const hour24 = (hh % 12) + (h12[3].toLowerCase() === "pm" ? 12 : 0);
    return `${String(hour24).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  }
  return null;
}

function parseDayToken(raw: unknown, allowSingleLetter = false): DayOfWeek | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/schema\.org\//i, "")
    .replace(/\.$/, "")
    .toLowerCase();
  if (!allowSingleLetter && cleaned.length === 1) return null;
  return FULL_DAY_MAP[cleaned] ?? null;
}

function expandDayRange(start: DayOfWeek, end: DayOfWeek): DayOfWeek[] {
  const startIdx = WEEKDAYS.indexOf(start);
  const endIdx = WEEKDAYS.indexOf(end);
  if (startIdx < 0 || endIdx < 0) return [];
  const days: DayOfWeek[] = [];
  let i = startIdx;
  for (let step = 0; step < 7; step++) {
    days.push(WEEKDAYS[i]);
    if (i === endIdx) break;
    i = (i + 1) % 7;
  }
  return days;
}

function expandDaySpec(spec: string): DayOfWeek[] | null {
  const normalized = spec.trim().replace(/[–—]/g, "-");
  if (/^(?:daily|every\s+day|everyday|7\s+days(?:\s+a\s+week)?|open\s+daily)$/i.test(normalized)) {
    return [...WEEKDAYS];
  }
  const out: DayOfWeek[] = [];
  const parts = normalized.split(/\s*(?:,|&|\band\b)\s*/i).filter(Boolean);
  if (!parts.length) return null;
  for (const part of parts) {
    const range = part.match(/^([A-Za-z.]+)\s*(?:-|to|through|thru)\s*([A-Za-z.]+)$/i);
    if (range) {
      const allowSingle = range[1].length === 1 && range[2].length === 1;
      const start = parseDayToken(range[1], allowSingle);
      const end = parseDayToken(range[2], allowSingle);
      if (!start || !end) return null;
      for (const d of expandDayRange(start, end)) {
        if (!out.includes(d)) out.push(d);
      }
      continue;
    }
    const single = parseDayToken(part, false);
    if (!single) return null;
    if (!out.includes(single)) out.push(single);
  }
  return out.length > 0 ? out : null;
}

function finalizeHours(raw: Partial<Record<DayOfWeek, HoursWindow[]>>): Hours | null {
  let hasAnyOpen = false;
  const out: Hours = {};
  for (const day of WEEKDAYS) {
    const slots = raw[day] ?? [];
    const unique: HoursWindow[] = [];
    for (const slot of slots) {
      if (slot.open === slot.close) return null;
      // Reject inverted same-day typos (e.g. "11pm-4pm" -> 23:00-16:00); genuine
      // overnight schedules close at or before 04:00.
      if (slot.close < slot.open && slot.close > "04:00") return null;
      if (!unique.some((u) => u.open === slot.open && u.close === slot.close)) {
        unique.push(slot);
      }
    }
    unique.sort((a, b) => a.open.localeCompare(b.open));
    if (unique.length > 2) return null;
    if (
      unique.length === 2 &&
      !(unique[0].open < unique[0].close && unique[0].close <= unique[1].open && unique[1].open < unique[1].close)
    ) {
      return null;
    }
    if (unique.length > 0) hasAnyOpen = true;
    out[day] = unique;
  }
  return hasAnyOpen ? out : null;
}

function parseOpeningHoursSpec(spec: unknown): Hours | null {
  const entries = Array.isArray(spec) ? spec : [spec];
  if (!entries.length || entries.length > 28) return null;
  const raw: Partial<Record<DayOfWeek, HoursWindow[]>> = {};

  for (const item of entries) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const row = item as Record<string, unknown>;
    if ("validFrom" in row || "validThrough" in row) continue;
    const dayInput = Array.isArray(row.dayOfWeek) ? row.dayOfWeek : [row.dayOfWeek];
    if (!dayInput.length) return null;
    const days: DayOfWeek[] = [];
    for (const d of dayInput) {
      if (typeof d !== "string") return null;
      const expanded = expandDaySpec(d.replace(/^https?:\/\/schema\.org\//i, ""));
      if (!expanded) return null;
      for (const day of expanded) {
        if (!days.includes(day)) days.push(day);
      }
    }

    const openRaw = typeof row.opens === "string" ? row.opens.trim() : "";
    const closeRaw = typeof row.closes === "string" ? row.closes.trim() : "";
    if (/^closed$/i.test(openRaw) || /^closed$/i.test(closeRaw)) {
      for (const day of days) {
        if (raw[day] && raw[day]!.length > 0) return null;
        raw[day] = [];
      }
      continue;
    }

    const open = normalizeClock(openRaw);
    const close = normalizeClock(closeRaw);
    if (!open || !close) return null;

    if (open === "00:00" && close === "00:00") {
      for (const day of days) {
        if (raw[day] && raw[day]!.length > 0) return null;
        raw[day] = [];
      }
      continue;
    }

    if (open === close) return null;
    for (const day of days) {
      raw[day] ??= [];
      raw[day]!.push({ open, close });
    }
  }

  return finalizeHours(raw);
}

function parseTimeWindowsList(rawTimes: string): HoursWindow[] | null {
  const cleaned = rawTimes.trim().replace(/[–—]/g, "-");
  if (/^closed$/i.test(cleaned)) return [];
  const windows: HoursWindow[] = [];
  const clockExpr = "(\\d{1,2}(?::\\d{2})?(?:\\s*[ap]\\.?m\\.?)?|noon|midnight)";
  const spanRe = new RegExp(`^${clockExpr}\\s*(?:-|to|through|thru)\\s*${clockExpr}$`, "i");
  for (const part of cleaned.split(/\s*(?:,|&|\band\b|\/)\s*/i).filter(Boolean)) {
    const m = part.match(spanRe);
    if (!m) return null;
    let openToken = m[1].trim();
    const closeToken = m[2].trim();
    // Handle shorthand like "9 - 5pm" where only closing side carries am/pm.
    const openHasMeridiem = /[ap]\.?m\.?|noon|midnight|:\d{2}$/i.test(openToken);
    const closeMeridiem = closeToken.match(/([ap])\.?m\.?$/i);
    if (!openHasMeridiem && closeMeridiem) {
      const openNum = Number(openToken);
      const closeNum = Number(closeToken.replace(/[^0-9:].*$/, "").split(":")[0]);
      if (Number.isFinite(openNum) && Number.isFinite(closeNum)) {
        const inferred = closeMeridiem[1].toLowerCase() === "p" && openNum > closeNum && openNum < 12 ? "am" : `${closeMeridiem[1]}m`;
        openToken = `${openToken}${inferred}`;
      }
    }
    const open = normalizeClock(openToken);
    const close = normalizeClock(closeToken);
    if (!open || !close || open === close) return null;
    windows.push({ open, close });
  }
  return windows.length > 0 && windows.length <= 2 ? windows : null;
}

function parseOpeningHoursStrings(value: unknown): Hours | null {
  const items = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  if (!items.length || items.length > 28) return null;
  const raw: Partial<Record<DayOfWeek, HoursWindow[]>> = {};

  const segSplitRe = /;|,(?=\s*(?:Mo|Tu|We|Th|Fr|Sa|Su|Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Daily|Every\s+day)\b[^,;]*(?:\d|closed))/i;

  for (const entry of items) {
    if (typeof entry !== "string") return null;
    const normalized = entry.trim().replace(/[–—]/g, "-");
    if (!normalized) continue;
    for (const rawSegment of normalized.split(segSplitRe)) {
      const segment = rawSegment.replace(/^[\s,;]+|[\s,;]+$/g, "").trim();
      if (!segment) continue;
      const match = segment.match(
        /^([A-Za-z.,&\s-]+?)\s*:?\s+(closed|\d{1,2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?\s*(?:-|to)\s*(?:\d{1,2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?|noon|midnight)(?:\s*[,&]\s*\d{1,2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?\s*(?:-|to)\s*(?:\d{1,2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?|noon|midnight))?)$/i,
      );
      if (!match) return null;
      const days = expandDaySpec(match[1]);
      if (!days) return null;
      const windows = parseTimeWindowsList(match[2]);
      if (!windows) return null;
      for (const day of days) {
        raw[day] ??= [];
        raw[day]!.push(...windows);
      }
    }
  }

  return finalizeHours(raw);
}

function extractPostalCode(address?: string): string | null {
  if (!address) return null;
  const match = address.match(/\b(217\d{2}|210\d{2}|208\d{2})\b/);
  return match ? match[1] : null;
}

function extractStreetNumber(address?: string): string | null {
  if (!address) return null;
  const match = address.trim().match(/^(\d{1,6})\b/);
  return match ? match[1] : null;
}

function matchIdentity(
  entity: Record<string, unknown>,
  place: PlaceIdentityCandidate,
  pageHost: string,
): ("phone" | "street" | "postal" | "name")[] | null {
  const matched: ("phone" | "street" | "postal" | "name")[] = [];

  if (typeof entity.url === "string" && entity.url.trim()) {
    const entityHost = normalizeHost(entity.url);
    if (entityHost && !hostsBelongToSameOrg(entityHost, pageHost)) return null;
  }

  const expectedPhone = place.phone ? phoneDigits(place.phone) : "";
  const entityPhoneRaw =
    typeof entity.telephone === "string"
      ? entity.telephone
      : Array.isArray(entity.telephone) && typeof entity.telephone[0] === "string"
        ? entity.telephone[0]
        : "";
  const entityPhone = entityPhoneRaw ? phoneDigits(entityPhoneRaw) : "";
  if (expectedPhone.length === 10 && entityPhone.length === 10) {
    if (entityPhone !== expectedPhone) return null;
    matched.push("phone");
  }

  const addr = entity.address && typeof entity.address === "object" && !Array.isArray(entity.address)
    ? (entity.address as Record<string, unknown>)
    : undefined;
  if (addr) {
    const region = typeof addr.addressRegion === "string" ? addr.addressRegion.trim().toUpperCase() : "";
    if (region && region !== "MD" && region !== "MARYLAND") return null;

    const entityPostal = typeof addr.postalCode === "string" ? addr.postalCode.trim().slice(0, 5) : "";
    const expectedPostal = extractPostalCode(place.address);
    if (entityPostal && expectedPostal) {
      if (entityPostal !== expectedPostal) return null;
      matched.push("postal");
    }

    const entityStreet = typeof addr.streetAddress === "string" ? addr.streetAddress : "";
    const expectedStreetNum = extractStreetNumber(place.address);
    const entityStreetNum = extractStreetNumber(entityStreet);
    if (expectedStreetNum && entityStreetNum) {
      if (entityStreetNum !== expectedStreetNum) return null;
      matched.push("street");
    }
  } else if (typeof entity.address === "string" && entity.address.trim()) {
    // Squarespace and similar CMSes emit a plain-text multi-line address string.
    const addrText = entity.address.trim();
    const stateMatch = addrText.match(/,\s*(MD|Maryland|VA|Virginia|PA|Pennsylvania|WV|DC)\b/i);
    if (stateMatch && !/^(?:md|maryland)$/i.test(stateMatch[1])) return null;
    const expectedPostal = extractPostalCode(place.address);
    const entityPostal = extractPostalCode(addrText);
    if (entityPostal && expectedPostal) {
      if (entityPostal !== expectedPostal) return null;
      matched.push("postal");
    }
    const expectedStreetNum = extractStreetNumber(place.address);
    const entityStreetNum = extractStreetNumber(addrText);
    if (expectedStreetNum && entityStreetNum) {
      if (entityStreetNum !== expectedStreetNum) return null;
      matched.push("street");
    }
  }

  const entityName = typeof entity.name === "string" ? entity.name : "";
  if (entityName) {
    const cExpected = compact(place.name);
    const cEntity = compact(entityName);
    if (cExpected && cEntity && (cEntity.includes(cExpected) || cExpected.includes(cEntity))) {
      matched.push("name");
    }
  }

  const hasStrongAnchor =
    matched.includes("phone") ||
    matched.includes("street") ||
    (matched.includes("postal") && matched.includes("name"));

  return hasStrongAnchor ? matched : null;
}

function collectEntities(node: unknown, out: Record<string, unknown>[], depth = 0) {
  if (depth > 8) return;
  if (Array.isArray(node)) {
    for (const item of node) collectEntities(item, out, depth + 1);
    return;
  }
  if (!node || typeof node !== "object") return;
  const obj = node as Record<string, unknown>;
  if ("openingHoursSpecification" in obj || "openingHours" in obj) {
    out.push(obj);
  }
  if (Array.isArray(obj["@graph"])) collectEntities(obj["@graph"], out, depth + 1);
  for (const key of ["mainEntity", "department", "subOrganization", "location", "publisher", "about", "itemListElement"]) {
    if (obj[key]) collectEntities(obj[key], out, depth + 1);
  }
}

function hasBlockingSpecialHours(entity: Record<string, unknown>): boolean {
  if (!("specialOpeningHoursSpecification" in entity)) return false;
  const val = entity.specialOpeningHoursSpecification;
  if (Array.isArray(val)) return val.length > 0;
  return Boolean(val);
}

export function extractJsonLdHoursFromHtml(
  place: PlaceIdentityCandidate,
  receipt: WebsiteFetchReceipt,
): WebsiteHoursRecord | null {
  const placeHost = place.website ? normalizeHost(place.website) : null;
  const receiptHost = normalizeHost(receipt.url);
  if (!isAllowedReceiptHost(placeHost, receiptHost) || !receiptHost) return null;

  const scriptRe = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  const entities: Record<string, unknown>[] = [];
  for (const match of receipt.html.matchAll(scriptRe)) {
    const body = match[1]?.trim();
    if (!body) continue;
    try {
      const parsed = JSON.parse(body);
      collectEntities(parsed, entities);
    } catch {
      // Ignore malformed JSON-LD blocks.
    }
  }

  const matchedResults: { hours: Hours; matchedFields: ("phone" | "street" | "postal" | "name")[] }[] = [];
  for (const entity of entities) {
    if (hasBlockingSpecialHours(entity)) return null;
    const matchedFields = matchIdentity(entity, place, receiptHost);
    if (!matchedFields) continue;
    const hours =
      ("openingHoursSpecification" in entity ? parseOpeningHoursSpec(entity.openingHoursSpecification) : null) ??
      ("openingHours" in entity ? parseOpeningHoursStrings(entity.openingHours) : null);
    if (!hours) continue;
    if (!mayPublishVisitabilityHours(place.slug, hours, new Date(receipt.observedAt))) continue;
    matchedResults.push({ hours, matchedFields });
  }

  let resolved: { hours: Hours; matchedFields: ("phone" | "street" | "postal" | "name")[] } | null = null;
  if (matchedResults.length > 0) {
    const firstSerialized = JSON.stringify(matchedResults[0].hours);
    if (matchedResults.some((item) => JSON.stringify(item.hours) !== firstSerialized)) {
      return null;
    }
    resolved = matchedResults[0];
  } else {
    resolved = extractMicrodataOrVisibleHours(place, receipt.html, receipt.observedAt);
  }

  if (!resolved) return null;

  const observedAt = new Date(receipt.observedAt).toISOString();
  const expiresAt = websiteHoursExpiry(observedAt);
  const sha256 = createHash("sha256").update(receipt.html).digest("hex");

  return {
    slug: place.slug,
    source_url: receipt.url,
    source_name: place.name,
    source_sha256: sha256,
    observed_at: observedAt,
    expires_at: expiresAt,
    coverage_from: easternDayKey(new Date(observedAt)),
    coverage_through: easternDayKey(new Date(expiresAt)),
    identity_proof: {
      hostname: receiptHost,
      matched_fields: resolved.matchedFields,
    },
    hours: resolved.hours,
  };
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    // Keep table cells and definition pairs on the same logical line so
    // `<tr><td>Monday</td><td>9am - 5pm</td></tr>` becomes `Monday: 9am - 5pm`.
    .replace(/<\/(?:td|th|dt)>\s*<(?:td|th|dd)\b[^>]*>/gi, ": ")
    .replace(/<\/?(?:p|div|li|br|tr|h[1-6]|section|footer|article|header|aside|dl)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#8211;|&ndash;|&#8212;|&mdash;/gi, "-")
    .replace(/&#x2013;|&#x2014;/gi, "-")
    .replace(/[ \t]+/g, " ")
    .replace(/\n+/g, "\n")
    .trim();
}

function matchPageIdentity(
  visibleText: string,
  place: PlaceIdentityCandidate,
): ("phone" | "street" | "postal" | "name")[] | null {
  const matched: ("phone" | "street" | "postal" | "name")[] = [];
  const digitsOnly = visibleText.replace(/\D/g, "");
  const expectedPhone = place.phone ? phoneDigits(place.phone) : "";
  if (expectedPhone.length === 10 && digitsOnly.includes(expectedPhone)) {
    matched.push("phone");
  }

  const expectedPostal = extractPostalCode(place.address);
  if (expectedPostal && new RegExp(`\\b${expectedPostal}\\b`).test(visibleText)) {
    matched.push("postal");
  }

  const expectedStreetNum = extractStreetNumber(place.address);
  const streetWord = place.address
    ?.replace(/^\d+\s+/, "")
    .split(",")[0]
    ?.replace(/\b(?:N|S|E|W|North|South|East|West|St|Street|Rd|Road|Ave|Avenue|Blvd|Boulevard|Dr|Drive|Ln|Lane|Pike|Way|Ct|Court|Ste|Suite|Route|Rt)\b\.?/gi, "")
    .trim()
    .split(/\s+/)[0];
  if (
    expectedStreetNum &&
    streetWord &&
    streetWord.length >= 4 &&
    new RegExp(`\\b${expectedStreetNum}\\b[^\\n]{0,55}\\b${streetWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(visibleText)
  ) {
    matched.push("street");
  }

  const cExpected = compact(place.name);
  if (cExpected.length >= 4 && compact(visibleText).includes(cExpected)) {
    matched.push("name");
  }

  const hasStrongAnchor =
    matched.includes("phone") ||
    matched.includes("street") ||
    (matched.includes("postal") && matched.includes("name"));

  return hasStrongAnchor ? matched : null;
}

const DAY_WORD = "(?:Monday|Mondays|Tuesday|Tuesdays|Wednesday|Wednesdays|Thursday|Thursdays|Friday|Fridays|Saturday|Saturdays|Sunday|Sundays|Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun|Daily|Every\\s+day|Everyday|Open\\s+daily|7\\s+days(?:\\s+a\\s+week)?)";
const DAY_SPEC_RE = `(?:${DAY_WORD}(?:\\s*(?:-|to|through|thru|,|&|and)\\s*${DAY_WORD})*|M\\s*-\\s*F)`;
const CLOCK12 = "(?:\\d{1,2}(?::\\d{2})?\\s*(?:a\\.?m\\.?|p\\.?m\\.?)|noon|midnight)";
const TIME_SPAN = `(?:\\d{1,2}(?::\\d{2})?(?:\\s*(?:a\\.?m\\.?|p\\.?m\\.?))?|noon|midnight)\\s*(?:-|to|through|thru)\\s*${CLOCK12}`;
const TIME_LIST_RE = `(?:closed|${TIME_SPAN}(?:\\s*(?:,|&|and|\\/)\\s*${TIME_SPAN})?)`;

const DAY_ONLY_LINE = new RegExp(`^(${DAY_SPEC_RE})\\s*:?$`, "i");
const TIME_ONLY_LINE = new RegExp(`^(${TIME_LIST_RE})$`, "i");
const FULL_SCHEDULE_LINE = new RegExp(`^(${DAY_SPEC_RE})\\s*[:|-]?\\s*(${TIME_LIST_RE})$`, "i");
const CLOSED_PREFIX_LINE = new RegExp(`^closed\\s+(?:on\\s+)?(${DAY_SPEC_RE})$`, "i");

/** Merge 2-line flex/grid hours blocks (`Monday` + `9:00 AM - 5:00 PM`) and split inline pipe/bullet schedules. */
function normalizeVisibleLines(visibleText: string): string[] {
  const rawLines: string[] = [];
  for (const raw of visibleText.replace(/[–—]/g, "-").split("\n")) {
    const cleaned = raw
      .replace(/^[•·*]\s*/, "")
      .replace(/^(?:hours|store\s+hours|business\s+hours|open|opening\s+hours|tasting\s+room\s+hours)\s*:\s*/i, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned) continue;
    // Split multi-segment footer lines like "Mon-Fri 9am-5pm | Sat 10am-4pm | Sun Closed"
    if (/[|•·;]/.test(cleaned) && (cleaned.match(/\b(?:mon|tue|wed|thu|fri|sat|sun|daily|closed)\b/gi)?.length ?? 0) >= 2) {
      for (const seg of cleaned.split(/\s*[|•·;]\s*/)) {
        const s = seg.replace(/[,;.]+$/, "").trim();
        if (s) rawLines.push(s);
      }
      continue;
    }
    rawLines.push(cleaned.replace(/[,;]+$/, "").trim());
  }

  const merged: string[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (i + 1 < rawLines.length && DAY_ONLY_LINE.test(line) && TIME_ONLY_LINE.test(rawLines[i + 1])) {
      merged.push(`${line.replace(/:$/, "")}: ${rawLines[i + 1]}`);
      i++;
      continue;
    }
    merged.push(line);
  }
  return merged;
}

function parseScheduleLine(line: string): { days: DayOfWeek[]; windows: HoursWindow[] } | null {
  const closedPrefix = line.match(CLOSED_PREFIX_LINE);
  if (closedPrefix) {
    const days = expandDaySpec(closedPrefix[1]);
    if (!days) return null;
    return { days, windows: [] };
  }
  const m = line.match(FULL_SCHEDULE_LINE);
  if (!m) return null;
  const days = expandDaySpec(m[1]);
  if (!days) return null;
  const windows = parseTimeWindowsList(m[2]);
  if (!windows) return null;
  return { days, windows };
}

function parseVisibleWeeklyHours(visibleText: string): Hours | null {
  const lines = normalizeVisibleLines(visibleText);
  const parsedBlocks: Hours[] = [];
  let i = 0;

  while (i < lines.length) {
    if (!parseScheduleLine(lines[i])) {
      i++;
      continue;
    }
    const raw: Partial<Record<DayOfWeek, HoursWindow[]>> = {};
    let coveredDays = 0;
    let valid = true;
    let j = i;
    let gaps = 0;
    while (j < lines.length && j - i < 16 && coveredDays < 7) {
      const parsed = parseScheduleLine(lines[j]);
      if (!parsed) {
        gaps++;
        if (gaps > 1) break;
        j++;
        continue;
      }
      gaps = 0;
      for (const d of parsed.days) {
        if (raw[d]) {
          valid = false;
          break;
        }
        raw[d] = parsed.windows;
        coveredDays++;
      }
      if (!valid) break;
      j++;
    }
    if (!valid) {
      i = Math.max(i + 1, j);
      continue;
    }
    if (coveredDays === 7) {
      const finalized = finalizeHours(raw);
      if (finalized) parsedBlocks.push(finalized);
    }
    i = Math.max(i + 1, j);
  }

  if (!parsedBlocks.length) return null;
  const first = JSON.stringify(parsedBlocks[0]);
  if (parsedBlocks.some((b) => JSON.stringify(b) !== first)) return null;
  return parsedBlocks[0];
}

function extractMicrodataOrVisibleHours(
  place: PlaceIdentityCandidate,
  html: string,
  observedAt: string,
): { hours: Hours; matchedFields: ("phone" | "street" | "postal" | "name")[] } | null {
  const visibleText = stripHtmlToText(html);
  const matchedFields = matchPageIdentity(visibleText, place);
  if (!matchedFields) return null;

  // 1. Try Schema.org Microdata itemprop="openingHours" attributes first.
  const microdataValues: string[] = [];
  const metaRe = /<(?:meta|link|time|span|div|li|tr)\b[^>]*\bitemprop\s*=\s*["']openingHours["'][^>]*>/gi;
  for (const match of html.matchAll(metaRe)) {
    const tag = match[0];
    const attr = tag.match(/\b(?:content|datetime)\s*=\s*["']([^"']+)["']/i);
    if (attr?.[1]) microdataValues.push(attr[1].trim());
  }
  if (microdataValues.length > 0) {
    const microdataHours = parseOpeningHoursStrings(microdataValues);
    if (microdataHours && mayPublishVisitabilityHours(place.slug, microdataHours, new Date(observedAt))) {
      return { hours: microdataHours, matchedFields };
    }
  }

  // 2. Fallback to unambiguous full 7-day visible weekly schedule blocks on verified pages.
  const visibleHours = parseVisibleWeeklyHours(visibleText);
  if (visibleHours && mayPublishVisitabilityHours(place.slug, visibleHours, new Date(observedAt))) {
    return { hours: visibleHours, matchedFields };
  }

  return null;
}

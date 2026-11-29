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

const LOCAL_BUSINESS_TYPES = new Set([
  "LocalBusiness",
  "FoodEstablishment",
  "Restaurant",
  "CafeOrCoffeeShop",
  "BarOrPub",
  "Bakery",
  "Brewery",
  "Distillery",
  "Winery",
  "IceCreamShop",
  "FastFoodRestaurant",
  "Store",
  "GroceryStore",
  "BookStore",
  "ClothingStore",
  "HardwareStore",
  "HomeGoodsStore",
  "LiquorStore",
  "PetStore",
  "SportingGoodsStore",
  "ConvenienceStore",
  "DepartmentStore",
  "Florist",
  "FurnitureStore",
  "GardenStore",
  "JewelryStore",
  "MusicStore",
  "ShoeStore",
  "ToyStore",
  "AutoRepair",
  "AutoDealer",
  "AutomotiveBusiness",
  "BeautySalon",
  "HairSalon",
  "HealthAndBeautyBusiness",
  "DaySpa",
  "NailSalon",
  "ExerciseGym",
  "HealthClub",
  "SportsActivityLocation",
  "BowlingAlley",
  "GolfCourse",
  "MovieTheater",
  "Museum",
  "ArtGallery",
  "Library",
  "EntertainmentBusiness",
  "LodgingBusiness",
  "Hotel",
  "BedAndBreakfast",
  "Dentist",
  "MedicalClinic",
  "Pharmacy",
  "VeterinaryCare",
  "Veterinarian",
  "AnimalShelter",
  "DryCleaningOrLaundry",
  "ProfessionalService",
  "RealEstateAgent",
  "FinancialService",
  "BankOrCreditUnion",
  "CivicStructure",
  "Park",
  "Place",
  "Organization",
]);

const FULL_DAY_MAP: Record<string, DayOfWeek> = {
  monday: "mon",
  mon: "mon",
  mo: "mon",
  tuesday: "tue",
  tue: "tue",
  tu: "tue",
  wednesday: "wed",
  wed: "wed",
  we: "wed",
  thursday: "thu",
  thu: "thu",
  th: "thu",
  friday: "fri",
  fri: "fri",
  fr: "fri",
  saturday: "sat",
  sat: "sat",
  sa: "sat",
  sunday: "sun",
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

function normalizeClock(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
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

function parseDayToken(raw: unknown): DayOfWeek | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/schema\.org\//i, "")
    .toLowerCase();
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

function finalizeHours(raw: Partial<Record<DayOfWeek, HoursWindow[]>>): Hours | null {
  let hasAnyOpen = false;
  const out: Hours = {};
  for (const day of WEEKDAYS) {
    const slots = raw[day] ?? [];
    // Deduplicate identical windows emitted twice in a graph.
    const unique: HoursWindow[] = [];
    for (const slot of slots) {
      if (slot.open === slot.close) return null;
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
      const parsed = parseDayToken(d);
      if (!parsed) return null;
      days.push(parsed);
    }

    const open = normalizeClock(row.opens);
    const close = normalizeClock(row.closes);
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

function parseOpeningHoursStrings(value: unknown): Hours | null {
  const items = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  if (!items.length || items.length > 21) return null;
  const raw: Partial<Record<DayOfWeek, HoursWindow[]>> = {};

  for (const entry of items) {
    if (typeof entry !== "string") return null;
    for (const segment of entry.split(/[;,]/).map((s) => s.trim()).filter(Boolean)) {
      const match = segment.match(/^([A-Za-z]{2,9})(?:\s*-\s*([A-Za-z]{2,9}))?\s+(\d{1,2}:\d{2}(?:\s*[ap]m)?)\s*-\s*(\d{1,2}:\d{2}(?:\s*[ap]m)?)$/i);
      if (!match) return null;
      const startDay = parseDayToken(match[1]);
      const endDay = match[2] ? parseDayToken(match[2]) : startDay;
      const open = normalizeClock(match[3]);
      const close = normalizeClock(match[4]);
      if (!startDay || !endDay || !open || !close || open === close) return null;
      for (const day of expandDayRange(startDay, endDay)) {
        raw[day] ??= [];
        raw[day]!.push({ open, close });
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

  // If entity specifies its own URL, its host must match the place website host.
  if (typeof entity.url === "string" && entity.url.trim()) {
    const entityHost = normalizeHost(entity.url);
    if (entityHost && entityHost !== pageHost) return null;
  }

  // Phone match (strongest single location anchor)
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

  // Address match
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
  }

  // Name match
  const entityName = typeof entity.name === "string" ? entity.name : "";
  if (entityName) {
    const cExpected = compact(place.name);
    const cEntity = compact(entityName);
    if (cExpected && cEntity && (cEntity.includes(cExpected) || cExpected.includes(cEntity))) {
      matched.push("name");
    }
  }

  // Require at least one concrete physical/contact anchor (phone or street) OR (postal + name)
  const hasStrongAnchor =
    matched.includes("phone") ||
    matched.includes("street") ||
    (matched.includes("postal") && matched.includes("name"));

  return hasStrongAnchor ? matched : null;
}

function collectEntities(node: unknown, out: Record<string, unknown>[]) {
  if (Array.isArray(node)) {
    for (const item of node) collectEntities(item, out);
    return;
  }
  if (!node || typeof node !== "object") return;
  const obj = node as Record<string, unknown>;
  const types = Array.isArray(obj["@type"]) ? obj["@type"] : typeof obj["@type"] === "string" ? [obj["@type"]] : [];
  if (types.some((t) => typeof t === "string" && LOCAL_BUSINESS_TYPES.has(t.replace(/^https?:\/\/schema\.org\//i, "")))) {
    if ("openingHoursSpecification" in obj || "openingHours" in obj) {
      out.push(obj);
    }
  }
  if (Array.isArray(obj["@graph"])) collectEntities(obj["@graph"], out);
  for (const key of ["mainEntity", "department", "subOrganization", "location"]) {
    if (obj[key]) collectEntities(obj[key], out);
  }
}

export function extractJsonLdHoursFromHtml(
  place: PlaceIdentityCandidate,
  receipt: WebsiteFetchReceipt,
): WebsiteHoursRecord | null {
  const placeHost = place.website ? normalizeHost(place.website) : null;
  const receiptHost = normalizeHost(receipt.url);
  if (!placeHost || !receiptHost || placeHost !== receiptHost) return null;

  const scriptRe = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  const entities: Record<string, unknown>[] = [];
  for (const match of receipt.html.matchAll(scriptRe)) {
    const body = match[1]?.trim();
    if (!body) continue;
    try {
      const parsed = JSON.parse(body);
      collectEntities(parsed, entities);
    } catch {
      // Ignore malformed JSON-LD script blocks.
    }
  }

  if (!entities.length) {
    const fallback = extractMicrodataOrVisibleHours(place, receipt.html, receipt.observedAt);
    if (!fallback) return null;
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
        matched_fields: fallback.matchedFields,
      },
      hours: fallback.hours,
    };
  }

  // Reject entities with unparsed specialOpeningHoursSpecification so we never hide holiday overrides.
  const matchedResults: { hours: Hours; matchedFields: ("phone" | "street" | "postal" | "name")[] }[] = [];
  for (const entity of entities) {
    if ("specialOpeningHoursSpecification" in entity) return null;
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
    // Reject conflicting schedules across multiple matching JSON-LD entities on the same page.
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
    .replace(/<\/?(?:p|div|li|br|tr|td|th|h[1-6]|section|footer|dt|dd)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#8211;|&ndash;|&#8212;|&mdash;/gi, "-")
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
    ?.replace(/\b(?:N|S|E|W|North|South|East|West|St|Street|Rd|Road|Ave|Avenue|Blvd|Boulevard|Dr|Drive|Ln|Lane|Pike|Way|Ct|Court|Ste|Suite)\b\.?/gi, "")
    .trim()
    .split(/\s+/)[0];
  if (
    expectedStreetNum &&
    streetWord &&
    streetWord.length >= 4 &&
    new RegExp(`\\b${expectedStreetNum}\\b[^\\n]{0,45}\\b${streetWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(visibleText)
  ) {
    matched.push("street");
  }

  const cExpected = compact(place.name);
  if (cExpected.length >= 4 && compact(visibleText).includes(cExpected)) {
    matched.push("name");
  }

  // Require either exact 10-digit phone or street number+name match (never postal alone).
  const hasStrongAnchor =
    matched.includes("phone") ||
    (matched.includes("street") && (matched.includes("postal") || matched.includes("name")));

  return hasStrongAnchor ? matched : null;
}

function parseVisibleWeeklyHours(visibleText: string): Hours | null {
  const lines = visibleText.split("\n").map((line) => line.trim()).filter(Boolean);
  const clock12 = "(\\d{1,2}(?::\\d{2})?\\s*(?:a\\.?m\\.?|p\\.?m\\.?))";
  const dayToken = "(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)";
  const lineRe = new RegExp(
    `^${dayToken}(?:\\s*(?:-|to|through|thru)\\s*${dayToken})?\\s*[:|]?\\s*(closed|${clock12}\\s*(?:-|to|through|thru)\\s*${clock12})$`,
    "i",
  );

  const normalizeDayName = (raw: string): DayOfWeek | null => {
    const cleaned = raw.toLowerCase().replace(/^tues$/, "tue").replace(/^thurs?$/, "thu");
    return parseDayToken(cleaned);
  };
  const normalize12h = (raw: string): string | null =>
    normalizeClock(raw.replace(/\./g, "").replace(/\s+/g, " ").trim());

  // Find contiguous blocks of day-schedule lines (allow up to 1 non-matching line gap within a 7-day table).
  const parsedBlocks: Hours[] = [];
  let i = 0;
  while (i < lines.length) {
    if (!lineRe.test(lines[i])) {
      i++;
      continue;
    }
    const raw: Partial<Record<DayOfWeek, HoursWindow[]>> = {};
    let coveredDays = 0;
    let valid = true;
    let j = i;
    let gaps = 0;
    while (j < lines.length && j - i < 14 && coveredDays < 7) {
      const m = lines[j].match(lineRe);
      if (!m) {
        gaps++;
        if (gaps > 1) break;
        j++;
        continue;
      }
      gaps = 0;
      const startDay = normalizeDayName(m[1]);
      const endDay = m[2] ? normalizeDayName(m[2]) : startDay;
      if (!startDay || !endDay) {
        valid = false;
        break;
      }
      const days = expandDayRange(startDay, endDay);
      if (m[3].toLowerCase() === "closed") {
        for (const d of days) {
          if (raw[d]) {
            valid = false;
            break;
          }
          raw[d] = [];
          coveredDays++;
        }
      } else {
        const open = normalize12h(m[4]);
        const close = normalize12h(m[5]);
        if (!open || !close || open === close) {
          valid = false;
          break;
        }
        for (const d of days) {
          if (raw[d]) {
            valid = false;
            break;
          }
          raw[d] = [{ open, close }];
          coveredDays++;
        }
      }
      if (!valid) break;
      j++;
    }
    if (!valid) return null;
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
  const metaRe = /<(?:meta|link|time|span|div|li)\b[^>]*\bitemprop\s*=\s*["']openingHours["'][^>]*>/gi;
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

  // 2. Fallback to unambiguous full 7-day visible weekly schedule blocks on single-location pages.
  const visibleHours = parseVisibleWeeklyHours(visibleText);
  if (visibleHours && mayPublishVisitabilityHours(place.slug, visibleHours, new Date(observedAt))) {
    return { hours: visibleHours, matchedFields };
  }

  return null;
}

/**
 * Bounded free first-party website hours collector (Schema.org JSON-LD,
 * microdata, and structured 7-day weekly hours tables).
 * Fetches only each place's own publishable website (zero paid APIs),
 * verifies location identity before accepting structured hours, preserves
 * still-fresh entries on transient fetch errors, and writes atomically to
 * src/data/places-website-hours.json.
 */
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { publicPlaces } from "../src/lib/loaders/places";
import { MERCHANT_HOURS_SOURCES } from "../src/lib/merchant-hours";
import { FCPL_BRANCHES } from "../src/lib/official-hours";
import { publishablePlaceWebsite } from "../src/lib/place-website-policy";
import STATUS_OVERRIDES from "../src/data/place-status-overrides.json" with { type: "json" };
import {
  reviewedWebsiteHoursConflict,
  validateWebsiteHoursArtifact,
  type WebsiteHoursArtifact,
  type WebsiteHoursRecord,
} from "../src/lib/website-hours";
import { extractJsonLdHoursFromHtml } from "./lib/website-jsonld-hours";

const MAX_RESPONSE_BYTES = 3_145_728;
const REQUEST_TIMEOUT_MS = 9_000;
const CONCURRENCY = 28;
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 (FrederickRadiusHours/1.0; +https://frederickradius.app/trust)";

async function fetchBoundedHtml(url: string): Promise<{ url: string; html: string; observedAt: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml",
      },
    });
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("text/html") && !contentType.toLowerCase().includes("xhtml")) {
      return null;
    }
    const reader = res.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > MAX_RESPONSE_BYTES) {
          await reader.cancel().catch(() => undefined);
          return null;
        }
        chunks.push(value);
      }
    }
    const html = Buffer.concat(chunks).toString("utf8");
    return { url: res.url || url, html, observedAt: new Date().toISOString() };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function registrableDomain(hostname: string): string {
  const parts = hostname.toLowerCase().replace(/^www\./, "").split(".").filter(Boolean);
  return parts.length >= 2 ? parts.slice(-2).join(".") : hostname.toLowerCase();
}

function findSameOriginHoursSubpages(baseUrl: string, html: string): string[] {
  let originUrl: URL;
  try {
    originUrl = new URL(baseUrl);
  } catch {
    return [];
  }
  const baseDomain = registrableDomain(originUrl.hostname);
  const anchorRe = /<a\b[^>]*\bhref\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const primary: string[] = [];
  const secondary: string[] = [];
  const seen = new Set<string>([originUrl.toString().replace(/\/$/, "")]);

  for (const match of html.matchAll(anchorRe)) {
    const rawHref = match[1]?.trim();
    const text = (match[2] ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!rawHref || /^(?:mailto:|tel:|javascript:)/i.test(rawHref)) continue;
    let resolved: URL;
    try {
      resolved = new URL(rawHref, originUrl);
    } catch {
      continue;
    }
    if (!["http:", "https:"].includes(resolved.protocol)) continue;
    if (registrableDomain(resolved.hostname) !== baseDomain) continue;
    if (/\.(?:pdf|jpg|jpeg|png|webp|svg|zip|mp4|doc|docx)$/i.test(resolved.pathname)) continue;
    const normalized = resolved.toString().replace(/\/$/, "");
    if (seen.has(normalized)) continue;
    seen.add(normalized);

    const path = resolved.pathname;
    if (/\/(?:hours|visit|location|locations|find-us|store-hours|directions)\b/i.test(path) || /\b(?:hours|location|visit\s+us)\b/i.test(text)) {
      primary.push(resolved.toString());
    } else if (/\/(?:contact|about|info|frederick)\b/i.test(path) || /\b(?:contact|directions)\b/i.test(text)) {
      secondary.push(resolved.toString());
    }
  }

  return [...primary, ...secondary].slice(0, 2);
}

export async function refreshWebsiteHours(args = process.argv.slice(2)) {
  const dryRun = args.includes("--dry-run");
  const limitArg = args.find((a) => a.startsWith("--limit="));
  const limit = limitArg ? Number(limitArg.slice("--limit=".length)) : Infinity;

  const outputPath = resolve("src/data/places-website-hours.json");
  let previousBySlug = new Map<string, WebsiteHoursRecord>();
  try {
    const raw = JSON.parse(readFileSync(outputPath, "utf8")) as unknown;
    validateWebsiteHoursArtifact(raw);
    previousBySlug = new Map(raw.places.map((row) => [row.slug, row]));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const enrolledSlugs = new Set<string>([
    ...FCPL_BRANCHES.map(([slug]) => slug),
    ...MERCHANT_HOURS_SOURCES.map((m) => m.slug),
    ...Object.keys(STATUS_OVERRIDES).filter((k) => !k.startsWith("_")),
  ]);

  const candidates = publicPlaces()
    .filter((place) => {
      if (enrolledSlugs.has(place.slug) || reviewedWebsiteHoursConflict(place.slug)) return false;
      if (place.is_operational && place.is_operational !== "operational") return false;
      return Boolean(publishablePlaceWebsite(place.website));
    })
    .slice(0, Number.isFinite(limit) && limit > 0 ? limit : undefined);

  const nowMs = Date.now();
  // A reviewed conflict keeps the full previous row, even after its clock expires.
  const nextRecords = [...previousBySlug.values()].filter((row) => reviewedWebsiteHoursConflict(row.slug));
  let fetched = 0;
  let matched = 0;
  let preserved = nextRecords.length;
  let failedFetch = 0;

  let cursor = 0;
  async function worker() {
    while (cursor < candidates.length) {
      const index = cursor++;
      const place = candidates[index];
      const website = publishablePlaceWebsite(place.website)!;
      const receipt = await fetchBoundedHtml(website);
      if (!receipt) {
        failedFetch += 1;
        const prev = previousBySlug.get(place.slug);
        if (prev && Date.parse(prev.expires_at) > nowMs) {
          nextRecords.push(prev);
          preserved += 1;
        }
        continue;
      }
      fetched += 1;
      const candidate = {
        slug: place.slug,
        name: place.name,
        address: place.address,
        municipality: place.municipality,
        phone: place.phone,
        website,
      };
      let record = extractJsonLdHoursFromHtml(candidate, receipt);
      if (!record) {
        const subpages = findSameOriginHoursSubpages(receipt.url, receipt.html);
        for (const subpageUrl of subpages) {
          const subReceipt = await fetchBoundedHtml(subpageUrl);
          if (subReceipt) {
            record = extractJsonLdHoursFromHtml(candidate, subReceipt);
            if (record) break;
          }
        }
      }
      if (record) {
        nextRecords.push(record);
        matched += 1;
      } else {
        const prev = previousBySlug.get(place.slug);
        if (prev && Date.parse(prev.expires_at) > nowMs) {
          nextRecords.push(prev);
          preserved += 1;
        }
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(1, candidates.length)) }, () => worker()));

  nextRecords.sort((a, b) => a.slug.localeCompare(b.slug));
  const artifact: WebsiteHoursArtifact = {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    places: nextRecords,
  };
  validateWebsiteHoursArtifact(artifact);

  if (!dryRun) {
    const tempPath = `${outputPath}.tmp`;
    writeFileSync(tempPath, `${JSON.stringify(artifact, null, 2)}\n`);
    renameSync(tempPath, outputPath);
  }

  console.log(
    JSON.stringify({
      status: "complete",
      dryRun,
      candidates: candidates.length,
      fetched,
      failedFetch,
      matched,
      preserved,
      total: nextRecords.length,
    }),
  );
  return artifact;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  refreshWebsiteHours().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}

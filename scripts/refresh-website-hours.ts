/**
 * Bounded free first-party website hours collector (Schema.org JSON-LD,
 * microdata, and structured 7-day weekly hours tables).
 * Fetches only each place's own publishable website (zero paid APIs),
 * verifies location identity before accepting structured hours, preserves
 * complete prior records when an observation is unavailable, and writes atomically to
 * src/data/places-website-hours.json.
 */
import { readFileSync } from "node:fs";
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
} from "../src/lib/website-hours";
import { commitHoursArtifact } from "./lib/commit-merchant-hours";
import { acquireExclusiveLock } from "./lib/persistent-usage-budget";
import { extractJsonLdHoursFromHtml, type PlaceIdentityCandidate } from "./lib/website-jsonld-hours";
import { createWebsiteHoursEvidence, sha256, type WebsitePage, type WebsitePageMeta } from "./lib/website-hours-review-evidence";

const MAX_RESPONSE_BYTES = 3_145_728;
const REQUEST_TIMEOUT_MS = 9_000;
const CONCURRENCY = 28;
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 (FrederickRadiusHours/1.0; +https://frederickradius.app/trust)";

// Transport URLs can carry credentials or one-time query values. Only carry query
// pairs already present on this listing's public source into a candidate or private index.
function safeSourceUrl(raw: string, publicSource: string): string | null {
  if (raw.length > 4096) return null;
  try {
    const url = new URL(raw);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.hash) return null;
    const publicQuery = new URL(publicSource).searchParams;
    for (const [key, value] of url.searchParams) {
      if (/(?:token|secret|password|signature|credential|session|api.?key|auth|^key$|^sig$|^code$)/i.test(key) ||
          !publicQuery.getAll(key).includes(value)) return null;
    }
    return raw;
  } catch {
    return null;
  }
}

async function fetchBoundedHtml(url: string, publicSource: string): Promise<WebsitePage> {
  const meta: WebsitePageMeta = {
    requested_url: safeSourceUrl(url, publicSource), response_url: null, redirected: null, http_status: null, content_type: null,
    attempted_at: new Date().toISOString(), observed_at: null, source_sha256: null, bytes: null,
  };
  if (!meta.requested_url) return { meta, outcome: "withheld_url" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" },
    });
    meta.response_url = res.url ? safeSourceUrl(res.url, publicSource) : null;
    meta.redirected = res.redirected;
    meta.http_status = res.status;
    const mediaType = res.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
    meta.content_type = mediaType && /^[\w.+-]+\/[\w.+-]+$/.test(mediaType) ? mediaType.slice(0, 128) : null;
    if (res.url && !meta.response_url) return { meta, outcome: "withheld_url" };
    if (!res.ok) return { meta, outcome: "http_error" };
    if (!meta.response_url) return { meta, outcome: "missing_response_url" };
    if (!/text\/html|xhtml/i.test(meta.content_type ?? "")) return { meta, outcome: "unsupported_content_type" };
    const reader = res.body?.getReader();
    if (!reader) return { meta, outcome: "missing_body" };
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined);
        return { meta, outcome: "response_over_limit" };
      }
      chunks.push(value);
    }
    const raw = Buffer.concat(chunks);
    meta.observed_at = new Date().toISOString();
    meta.source_sha256 = sha256(raw);
    meta.bytes = raw.length;
    try {
      // Preserve any UTF-8 BOM. The parser hashes this string and must reproduce the raw SHA.
      const html = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw);
      return { meta, outcome: "html", body: { url: meta.response_url, html, raw, observedAt: meta.observed_at } };
    } catch {
      return { meta, outcome: "invalid_utf8" };
    }
  } catch {
    return { meta, outcome: meta.http_status === null ? "fetch_failed" : "read_failed" };
  } finally {
    controller.abort();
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

export async function refreshWebsiteHours(args = process.argv.slice(2), outputPath = resolve("src/data/places-website-hours.json")) {
  const dryRun = args.includes("--dry-run");
  const unlock = dryRun ? undefined : acquireExclusiveLock(outputPath + ".collect.lock", new Date(), "website hours collection");
  try {
    return await collect(args, outputPath, dryRun);
  } finally {
    unlock?.();
  }
}

async function collect(args: string[], outputPath: string, dryRun: boolean) {
  const limitArg = args.find((a) => a.startsWith("--limit="));
  const limit = limitArg ? Number(limitArg.slice("--limit=".length)) : Infinity;

  const previousBytes = readFileSync(outputPath);
  const previous: unknown = JSON.parse(previousBytes.toString("utf8"));
  validateWebsiteHoursArtifact(previous);
  const prior = new Map(previous.places.map(row => [row.slug, row]));
  const next = new Map(prior);
  const directory = process.env.WEBSITE_HOURS_REVIEW_EVIDENCE_DIR;
  const evidence = directory ? createWebsiteHoursEvidence(directory, previousBytes) : undefined;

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

  let fetched = 0;
  let matched = 0;
  let failedFetch = 0;
  let replaced = 0;
  const stop = new AbortController();
  async function visit(place: (typeof candidates)[number]) {
    const website = publishablePlaceWebsite(place.website)!;
    const identity: PlaceIdentityCandidate = {
      slug: place.slug, name: place.name, address: place.address,
      municipality: place.municipality, phone: place.phone, website: safeSourceUrl(website, website) ?? undefined,
    };
    async function inspect(url: string) {
      const page = await fetchBoundedHtml(url, website);
      const record = page.body ? extractJsonLdHoursFromHtml(identity, page.body) : null;
      if (!record) evidence?.record(identity, page, null, prior.has(place.slug));
      return { identity, page, record };
    }
    const home = await inspect(website);
    if (!home.page.body) {
      failedFetch += 1;
      return null;
    }
    fetched += 1;
    if (home.record) return home;
    for (const url of findSameOriginHoursSubpages(home.page.body.url, home.page.body.html)) {
      if (stop.signal.aborted) return null;
      const subpage = await inspect(url);
      if (subpage.record) return subpage;
    }
    return null;
  }

  function keep(match: Awaited<ReturnType<typeof visit>>) {
    if (!match?.record) return;
    const existing = prior.has(match.identity.slug);
    if (evidence?.record(match.identity, match.page, match.record, existing) === false) return;
    next.set(match.identity.slug, match.record);
    matched += 1;
    if (existing) replaced += 1;
  }

  // Preserve the first fatal error and keep the lock until all started visits finish.
  async function guardedVisit(place: (typeof candidates)[number], keepImmediately: boolean) {
    try {
      const match = await visit(place);
      if (keepImmediately && !stop.signal.aborted) keep(match);
      return match;
    } catch (error) {
      stop.abort(error);
      return null;
    }
  }

  // When space runs out, existing records with the earliest actual expiry get
  // first claim. Bounded groups preserve that order even if responses finish out of order.
  const known = candidates.filter(p => prior.has(p.slug)).sort((a, b) =>
    prior.get(a.slug)!.expires_at.localeCompare(prior.get(b.slug)!.expires_at) || a.slug.localeCompare(b.slug));
  for (let i = 0; i < known.length; i += CONCURRENCY) {
    const group = await Promise.all(known.slice(i, i + CONCURRENCY).map(p => guardedVisit(p, false)));
    stop.signal.throwIfAborted();
    group.forEach(keep);
  }
  const newPlaces = candidates.filter(p => !prior.has(p.slug));
  let cursor = 0;
  async function worker() {
    while (!stop.signal.aborted && cursor < newPlaces.length) await guardedVisit(newPlaces[cursor++], true);
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, newPlaces.length) }, () => worker()));
  stop.signal.throwIfAborted();

  const artifact: WebsiteHoursArtifact = {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    places: [...next.values()].sort((a, b) => a.slug.localeCompare(b.slug)),
  };
  validateWebsiteHoursArtifact(artifact);

  const serialized = JSON.stringify(artifact, null, 2) + "\n";
  if (evidence) {
    const selected = new Set(candidates.map(place => place.slug));
    evidence.finish(serialized, [...prior.keys()].filter(slug => !selected.has(slug)).sort());
  }

  if (!dryRun) commitHoursArtifact(outputPath, previousBytes, serialized);

  console.log(
    JSON.stringify({
      status: "complete",
      dryRun,
      candidates: candidates.length,
      fetched,
      failedFetch,
      matched,
      preserved: prior.size - replaced,
      total: next.size,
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

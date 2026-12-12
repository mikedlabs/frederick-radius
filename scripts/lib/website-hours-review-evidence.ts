import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import type { WebsiteHoursRecord } from "../../src/lib/website-hours";
import type { PlaceIdentityCandidate } from "./website-jsonld-hours";

export type WebsitePageMeta = {
  requested_url: string | null;
  response_url: string | null;
  redirected: boolean | null;
  http_status: number | null;
  content_type: string | null;
  attempted_at: string;
  observed_at: string | null;
  source_sha256: string | null;
  bytes: number | null;
};

export type WebsitePage = {
  meta: WebsitePageMeta;
  outcome: "html" | "fetch_failed" | "read_failed" | "http_error" | "withheld_url" | "missing_response_url"
    | "unsupported_content_type" | "missing_body" | "response_over_limit" | "invalid_utf8";
  body?: { raw: Buffer; html: string; url: string; observedAt: string };
};

export function sha256(contents: Buffer | string) {
  return createHash("sha256").update(contents).digest("hex");
}

// Separate pools keep newly matched pages from using space needed by prior schedules.
const LIMITS = { existing: 16 * 1024 * 1024, new: 2 * 1024 * 1024 };

export function createWebsiteHoursEvidence(directory: string, previousBytes: Buffer, limits = LIMITS) {
  const root = resolve(realpathSync(dirname(resolve(directory))), basename(resolve(directory)));
  const checkout = realpathSync(fileURLToPath(new URL("../../", import.meta.url)));
  const fromCheckout = relative(checkout, root);
  if (fromCheckout !== ".." && !fromCheckout.startsWith(".." + sep)) {
    throw new Error("Keep website review evidence outside the checkout.");
  }
  mkdirSync(root, { mode: 0o700 });
  const journal = resolve(root, "requests.jsonl");
  writeFileSync(journal, "", { flag: "wx", mode: 0o600 });
  const used = { existing: 0, new: 0 };
  const stored = new Set<string>();
  const context = {
    schema_version: 1,
    source_run: process.env.GITHUB_RUN_ID ?? null,
    source_attempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
    source_revision: process.env.GITHUB_SHA ?? null,
    source_path: "src/data/places-website-hours.json",
    previous_sha256: sha256(previousBytes),
    body_encoding: "gzip",
    compressed_byte_limits: limits,
    purpose: "unaccepted_website_hours_proposal",
    semantic_acceptance: false,
  };
  const writePrivate = (name: string, data: string | Buffer) =>
    writeFileSync(resolve(root, name), data, { flag: "wx", mode: 0o600 });
  writePrivate("run.json", JSON.stringify({ ...context, collection_complete: false }, null, 2) + "\n");

  return {
    record(identity: PlaceIdentityCandidate, page: WebsitePage, candidate: WebsiteHoursRecord | null, existing: boolean) {
      const pool = existing ? "existing" : "new";
      let file: string | null = null;
      let outcome: string = page.outcome === "html" ? "no_match" : page.outcome;
      if (candidate && page.body) {
        if (candidate.source_sha256 !== page.meta.source_sha256 || candidate.observed_at !== page.meta.observed_at ||
            candidate.source_url !== page.meta.response_url) throw new Error("Website candidate differs from its original response.");
        const name = candidate.source_sha256 + ".html.gz";
        if (stored.has(name)) {
          file = name;
        } else {
          const compressed = gzipSync(page.body.raw, { level: 3 });
          if (compressed.length <= limits[pool] - used[pool]) {
            writePrivate(name, compressed);
            stored.add(name);
            used[pool] += compressed.length;
            file = name;
          }
        }
        outcome = file ? "captured" : "retention_limit";
      }
      appendFileSync(journal, JSON.stringify({
        ...page.meta, identity, pool, outcome, evidence_file: file, candidate,
      }) + "\n");
      return outcome === "captured";
    },
    finish(proposedBytes: string, skipped: string[]) {
      const entries = readFileSync(journal, "utf8");
      const records = entries.trimEnd().split("\n").filter(Boolean).map(line => JSON.parse(line));
      const index = JSON.stringify({
        ...context, collection_complete: true, bytes_retained: used, records,
        skipped_previous_slugs: skipped, requests_sha256: sha256(entries),
        proposed_output_sha256: sha256(proposedBytes),
      }, null, 2) + "\n";
      writePrivate("index.sha256", sha256(index) + "  index.json\n");
      writePrivate("index.json", index);
    },
  };
}

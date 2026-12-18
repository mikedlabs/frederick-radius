#!/usr/bin/env node
/**
 * Color-token guard — lightweight. Keeps the palette tokens (the --app- family
 * in globals.css) the single source of truth for app UI color, so a surface
 * can't quietly grow its own hardcoded palette again (the way /beer did).
 * `style-lint.ts` enforces VOICE; this enforces COLOR — they're separate
 * concerns and there was no automated color check before.
 *
 * Flags, in app .tsx/.ts: a Tailwind arbitrary color utility whose value is a
 * bare hex — one of the bg / text / border / from / to / via / ring / fill /
 * stroke / decoration / outline / caret / accent / divide / shadow prefixes
 * carrying a hex value that starts right after the opening bracket. Use a
 * palette token in the arbitrary value instead (a var(--app-token) reference),
 * or the tolerated fallback form where the var() carries a hex fallback — that
 * still resolves to the token when the token is present.
 *
 * IMPORTANT — no example utility syntax in this file. Tailwind v4's content
 * scanner reads this script too, and it will mint a real (and sometimes
 * invalid) utility from any literal "prefix-[value]" it finds in a comment or
 * string here, which can break the generated stylesheet at build time. So the
 * shapes above are described in words, and the one place a bracket appears is
 * the detection regex below, where the brackets are escaped and cannot be read
 * as a class candidate. Keep it that way.
 *
 * Intentionally NOT flagged here:
 *   - inline style hex that must mirror Mapbox GL paint (GL can't read CSS
 *     vars); those are a documented, contained exception.
 *   - the var() with a hex fallback form (has "var(" before the hex).
 *
 * ALLOWLISTED surfaces (own palette, on purpose or as tracked debt):
 *   - marketing / pitch — the deliberately separate dark marketing world.
 *   - beer — KNOWN DEBT: the /beer vertical was built on a hardcoded
 *     brown/cream palette (~136 literals). Tracked for tokenization; listed
 *     here so the guard protects every OTHER surface today without a false
 *     red on work already scheduled. Remove this entry once /beer is tokenized.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const EXCLUDE = [
  "src/components/marketing/",
  "src/app/pitch/",
  // KNOWN DEBT — remove when /beer is tokenized (see docs/UI_AUDIT_2026-07-21.md).
  "src/components/beer/",
  "src/app/(app)/beer/",
  // Another organization's brand colour is not this palette's business. These
  // surfaces render partner and team identity on purpose: WLR Automotive's
  // navy, the Frederick Keys' orange, and the from-above booking partner. A
  // token would be WRONG here, because the colour belongs to them.
  "src/components/wlr/",
  "src/components/today/KeysScore.tsx",
  "src/components/today/KeysCard.tsx",
  "src/app/from-above/preview/",
];

// Matches an arbitrary color utility whose value is a bare hex — the "#" sits
// immediately inside the bracket. A value that begins with "var(" (a token
// reference, with or without a hex fallback) has var( before the hex and is
// skipped. The brackets here are escaped so the content scanner can't read
// this pattern as a real class candidate.
const BARE_HEX_UTILITY =
  /\b(?:bg|text|border|from|to|via|ring|fill|stroke|decoration|outline|caret|accent|divide|shadow)-\[#[0-9a-fA-F]{3,8}\]/;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (EXCLUDE.some((e) => p.includes(e))) continue;
    if (entry.isDirectory()) walk(p, out);
    else if (/\.(?:tsx?|css)$/.test(entry.name)) out.push(p);
  }
  return out;
}

/**
 * A SATURATED rgb()/rgba() literal, which is a palette colour wearing a
 * different syntax.
 *
 * This guard only ever matched hex, and only ever read .tsx/.ts. Both gaps met
 * in globals.css, where the retired vermilion #E14328 lived on as
 * `rgba(225,67,40,.5)` across seven beacon and pulse shadows while the check
 * reported a clean pass over it. A colour guard that cannot see the stylesheet
 * holding the palette is not much of a guard.
 *
 * Near-neutral values are allowed and deliberately so: white, black and the
 * warm-grey inks are how shadows and scrims are written, and they carry no
 * brand meaning. Channel spread separates the two cleanly. #E14328 spreads
 * 185; the widest legitimate neutral in the file spreads 20.
 */
const RGB_LITERAL = /\brgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/g;
const NEUTRAL_SPREAD = 40;

/**
 * An explicit, reasoned opt-out written at the offending line.
 *
 * Path-based exclusion cannot reach globals.css, where the marketing shell and
 * the WLR partner grid keep their own palettes in the same file as the app's.
 * Naming the exemption where it lives beats growing a path list nobody reads,
 * and it forces a reason to be written down next to the colour.
 */
const EXEMPT_MARKER = /palette-exempt/;

function saturatedRgbLiterals(line) {
  if (EXEMPT_MARKER.test(line)) return [];
  const found = [];
  for (const m of line.matchAll(RGB_LITERAL)) {
    const [r, g, b] = [m[1], m[2], m[3]].map(Number);
    if (![r, g, b].every((v) => v >= 0 && v <= 255)) continue;
    if (Math.max(r, g, b) - Math.min(r, g, b) <= NEUTRAL_SPREAD) continue;
    found.push(m[0].replace(/\s+/g, "") + ")");
  }
  return found;
}

// The migrated product surfaces must stay on the same scale, including
// inline styles and CSS modules. Tests may assert the absence of old classes.
const CORE_UI = /^src\/(?:components\/(?:today|event|place|ui)|app\/\(app\)\/(?:today|events|places))\//;
const FIXTURE = /\.(?:stories|test|spec)\./;
const PIXEL_TYPE = /\btext-\[\d*\.?\d+px\]|\bfont-size\s*:[^;{}]*?\d*\.?\d+px\b|\bfontSize:\s*(?:["']\d*\.?\d+px["']|\d+(?:\.\d+)?\s*[,}])/;
const UI_HEX = /(?<![\w-])#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})\b/i;

// Actual illustration colors are content. Only exempt the graphic itself.
function illustration(file, line) {
  return (file.endsWith("/CommunityNotes.tsx") && line.includes("PRIDE_STRIPES =")) ||
    (file.endsWith("/AnimatedSkyGlyph.tsx") && /\b(fill|stroke|stopColor)\b/.test(line)) ||
    (file.endsWith("/SkyHero.tsx") && /return \{ top: .+, mid: .+, bottom: /.test(line));
}

const files = walk("src");
const hits = [];
for (const file of files) {
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, i) => {
    if (CORE_UI.test(file) && !FIXTURE.test(file) && !/^\s*(\/\/|\/\*|\*)/.test(line)) {
      const withoutFallbacks = line.replace(/var\(\s*--app-[\w-]+\s*,\s*#[\da-f]{3,8}\s*\)/gi, "");
      const drift = line.match(PIXEL_TYPE) || (!illustration(file, line) && withoutFallbacks.match(UI_HEX));
      if (drift) hits.push(`${file}:${i + 1}  ${drift[0]}  Use the app type or color scale.`);
    }
    const m = line.match(BARE_HEX_UTILITY);
    if (m) hits.push(`${file}:${i + 1}  ${m[0]}`);
    for (const rgb of saturatedRgbLiterals(line)) {
      hits.push(`${file}:${i + 1}  ${rgb}`);
    }
  });
}

if (hits.length > 0) {
  console.error(
    `check-colors: ${hits.length} type or palette violations in app UI.\n` +
      `Use the shared text scale and var(--app-*) palette. ` +
      `See docs/UI_PRIMITIVES.md.\n`,
  );
  for (const h of hits) console.error("  " + h);
  process.exit(1);
}

console.log(`check-colors: ${files.length} files scanned, 0 type or palette violations. ✓`);

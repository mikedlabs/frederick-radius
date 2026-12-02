import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseMerchantOfficialHours } from "../../scripts/lib/merchant-official-hours";
import SOURCE_REGISTRY from "../data/source-registry.generated.json";
import { PLACE_BY_SLUG } from "../data/places";
import { getOpenStatus } from "./hours";
import { merchantHoursForPlace, MERCHANT_HOURS_SOURCES } from "./merchant-hours";

const source = MERCHANT_HOURS_SOURCES.find((entry) => entry.slug === "matsutake-sushi-and-steak-frederick")!;
const html = readFileSync("tests/fixtures/merchant-hours/matsutake-frederick.html", "utf8");
const observedAt = "2026-12-02T12:53:32.247Z";
const now = new Date("2026-12-02T15:30:00Z");
const parse = (body = html, url: string = source.url) => parseMerchantOfficialHours(source, { url, observedAt, html: body }, now);

describe("Matsutake's Frederick restaurant hours", () => {
  it("matches one catalog place and its native source owner", () => {
    expect(PLACE_BY_SLUG[source.slug]).toMatchObject({
      name: source.name, category: source.category, address: "5225 Buckeystown Pike",
      city: "Frederick", state: "MD", postal_code: "21704", phone: "(301) 631-5060",
    });
    expect(new URL(PLACE_BY_SLUG[source.slug].website!).href).toBe(source.url);
    expect(SOURCE_REGISTRY.filter((row) => row.id === source.ledger_id)).toMatchObject([
      { url: source.url, owner: source.name, collection: "workflow", transformFile: "scripts/lib/merchant-official-hours.ts" },
    ]);
  });

  it("reads all seven days and preserves the weekday break and source clock", () => {
    const row = parse();
    const lunch = { open: "11:30", close: "14:00" };
    const dinner = { open: "16:30", close: "21:30" };
    const weekday = [lunch, dinner];
    expect(row.hours).toEqual({
      mon: weekday, tue: weekday, wed: weekday, thu: weekday, fri: [lunch, { open: "16:30", close: "22:00" }],
      sat: [{ open: "12:00", close: "22:00" }], sun: [{ open: "12:00", close: "21:30" }],
    });
    expect(row.qualification).toBeUndefined();
    expect(row).toMatchObject({ source_sha256: createHash("sha256").update(html).digest("hex"), observed_at: observedAt, expires_at: "2026-12-09T12:53:32.247Z" });
    expect(getOpenStatus(row.hours, { verified: true }, new Date("2026-12-02T20:00:00Z"))).toMatchObject({ state: "closed" });
    expect(getOpenStatus(row.hours, { verified: true }, new Date("2026-12-02T23:00:00Z"))).toMatchObject({ state: "open" });
    expect(merchantHoursForPlace(PLACE_BY_SLUG[source.slug], { schema_version: 1, places: [row], review: [] }, new Date(row.expires_at))).toEqual({ enrolled: true });
  });

  it("reads changed ranges from the reviewed nodes", () => {
    expect(parse(html.replace("04:30 PM - 9:30 PM", "05:00 PM - 9:15 PM")).hours.thu?.[1]).toEqual({ open: "17:00", close: "21:15" });
  });

  it.each([
    ["head", "<title>Matsutake</title>", "<title>Matsutake Baltimore</title>"],
    ["wrong canonical", "</head>", '<link rel="canonical" href="https://other.example/"></head>'],
    ["name", "Sushi &amp; Steak", "Japanese Restaurant"],
    ["town", "Frederick, Maryland", "Rockville, Maryland"],
    ["wrong map address", "5225+", "5221+"],
    ["wrong ZIP", "MD+21704", "MD+21701"],
    ["map place ID", "0x5ea2959a29d7218f", "0x5ea2959a29d7218e"],
    ["ambiguous map address", "!5e0", "!2s500+Other+Road!5e0"],
    ["another map", "</body>", '<iframe src="https://other.example/"></iframe></body>'],
    ["map from another host", "www.google.com/maps", "other.example/maps"],
    ["document override", "<iframe src", '<iframe srcdoc="elsewhere" src'],
    ["visible site address for a different restaurant", "</body>", "<p>5522 Maple Road, Rockville, MD 20850</p></body>"],
    ["wrong telephone text", "Call us: 301 631 5060", "Call us: 301 631 5061"],
    ["wrong telephone link", "tel:3016315060", "tel:3016315061"],
    ["extra telephone", "</body>", '<a href="tel:3016315069">Call our other store</a></body>'],
    ["hidden place", 'id="location"', 'hidden id="location"'],
    ["hidden lunch period", "<h6>", '<h6 style="display: none">'],
    ["hidden dinner", "opening-hours-detail", "opening-hours-detail d-none"],
    ["missing Friday", "Friday, Dinner:", "Saturday, Dinner:"],
    ["overlapping lunch", "02:00 PM", "04:45 PM"],
    ["no weekday break", "02:00 PM", "04:30 PM"],
    ["kitchen only", "<h3>Opening hours", "<h3>Kitchen hours"],
    ["competing visible schedule", "</body>", "<p>Sunday 11:30 AM - 08:00 PM</p></body>"],
    ["hidden competing schedule", "</body>", '<p aria-hidden="true">Sat 10–4</p></body>'],
    ["unreviewed note inside the schedule", "</h6>", "</h6><p>Schedule may vary</p>"],
    ["last seating", "</body>", "<p>Last seating before dinner service ends.</p></body>"],
    ["holiday notice", "</body>", "<p>Christmas arrangements by request.</p></body>"],
    ["required reservation", "We gladly accept", "Booking is required. We gladly accept"],
  ])("holds %s", (_label, original, change) => {
    expect(html).toContain(original);
    expect(() => parse(html.replace(original, change))).toThrow();
  });

  it("rejects a different original URL", () => {
    expect(() => parse(html, source.url + "elsewhere")).toThrow(/Unapproved merchant source/);
  });
});

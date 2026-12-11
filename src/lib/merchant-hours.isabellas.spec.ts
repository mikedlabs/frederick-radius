import { describe, expect, it } from "vitest";
import { parseMerchantOfficialHours } from "../../scripts/lib/merchant-official-hours";
import { getOpenStatus } from "./hours";
import { mayUseLikelyOpenFallback } from "./likely-open";
import { merchantHoursForPlace, MERCHANT_HOURS_SOURCES, validateMerchantHoursArtifact } from "./merchant-hours";
import { openingHoursJsonLd } from "./seo/jsonld";

const source = MERCHANT_HOURS_SOURCES.find(item => item.slug === "isabellas-taverna-tapas-bar-frederick")!;
const observedAt = "2026-12-11T12:48:51.056Z";
const now = new Date("2026-12-12T03:30:00.000Z"); // Friday at 10:30 p.m. in Frederick.
const fixture = `<html><head>
  <title>Isabella's Taverna &amp; Tapas Bar - Isabella's Taverna &amp; Tapas Bar</title>
  <link rel="canonical" href="https://isabellas-tavern.com/">
  </head><body>
  <a href="https://www.toasttab.com/isabellas-taverna-tapas-bar-new">PLACE ORDER</a>
  <div class="et_pb_slide_description">
    <h1 class="et_pb_slide_title"><a href="https://isabellas-tavern.com/menus/#breakfast">Weekend Brunch</a></h1>
    <p>Saturday &amp; Sunday</p><p>From 8am-3pm</p><a>VIEW MENU</a>
  </div>
  <footer id="main-footer"><div id="block-9"><h4>Isabella's Taverna &amp; Tapas Bar</h4>
    <strong>Address:</strong><br>44 N Market Street, Frederick, MD 21701<br>
    <strong>Hours:</strong><br>Monday–CLOSED<br>Tuesday–Thursday: 11:30AM–9PM<br>
    Friday: 11:30AM–10PM (Bar 11PM)<br>Saturday: 8AM–10PM (Bar 11PM)<br>Sunday: 8AM–8PM
  </div></footer></body></html>`;
const parse = (html = fixture, url: string = source.url, clock = observedAt) =>
  parseMerchantOfficialHours(source, { url, observedAt: clock, html }, now);

describe("Isabella's first-party dining schedule", () => {
  it("keeps each service and Monday closure with the observed week", () => {
    const row = parse();
    expect(row.hours).toEqual({
      mon: [],
      tue: [{ open: "11:30", close: "21:00" }], wed: [{ open: "11:30", close: "21:00" }],
      thu: [{ open: "11:30", close: "21:00" }], fri: [{ open: "11:30", close: "22:00" }],
      sat: [{ open: "08:00", close: "22:00" }], sun: [{ open: "08:00", close: "20:00" }],
    });
    expect(row).toMatchObject({ observed_at: observedAt, coverage_from: "2026-12-11", coverage_through: "2026-12-18", expires_at: "2026-12-18T12:48:51.056Z",
      qualification: { scope: "kitchen", label: "Dining hours", usage: "display_only", note: "The bar stays open until 11 p.m. on Friday and Saturday. Weekend brunch runs from 8 a.m. to 3 p.m." } });
    expect(row.exceptions).toBeUndefined();
    const bundle = { schema_version: 1 as const, places: [row], review: [] };
    const place = { slug: source.slug, category: source.category, website: source.url };
    const publicHours = merchantHoursForPlace(place, bundle, now).hours;
    expect(publicHours?._official?.qualification?.usage).toBe("display_only");
    expect(getOpenStatus(publicHours, { verified: true }, now)).toEqual({ state: "unknown" });
    expect(mayUseLikelyOpenFallback({ state: "unknown" }, place)).toBe(false);
    expect(openingHoursJsonLd(publicHours)).toBeUndefined();
    expect(merchantHoursForPlace(place, bundle, new Date(row.expires_at)).hours).toBeUndefined();
    const stripped = { ...row, qualification: undefined };
    expect(() => validateMerchantHoursArtifact({ ...bundle, places: [stripped] })).toThrow(/^Qualified source hours must retain their display-only qualification\.$/);
  });

  it("keeps review of ordering links independent of the confirmed dining schedule", () => {
    expect(parse(fixture.replace("isabellas-taverna-tapas-bar-new", "new-order-service")).hours).toEqual(parse().hours);
  });

  const incomplete = /^Changed or incomplete qualified source evidence\.$/;
  const missingBlock = /^Missing or duplicate qualified source section\.$/;
  const wrongPage = /^Changed Isabella's source identity\.$/;
  const changedServices = /^Changed late bar or weekend brunch qualification\.$/;
  const hiddenHours = /^Hidden Isabella's hours or identity\.$/;
  const invisible = /^Qualified schedule identity and hours must be visible\.$/;
  const additionalDisclosure = /^Additional Isabella's hours, location or service notice\.$/;
  const competingHours = /^Additional structured Isabella's hours\.$/;

  it.each([
    ["44 N Market Street", "144 N Market Street", incomplete],
    ["21701", "21702", incomplete],
    ["Frederick, MD", "Frederick, VA", incomplete],
    ["block-9", "block-8", missingBlock],
    ["main-footer", "sidebar", missingBlock],
    ['rel="canonical" href="https://isabellas-tavern.com/"', 'rel="canonical" href="https://example.com/"', wrongPage],
    ["<title>Isabella", "<title>Another Isabella", wrongPage],
    ["<h4>Isabella", "<h4>Another Isabella", incomplete],
    ["Monday–CLOSED", "", incomplete],
    ["Tuesday–Thursday:", "Tuesday–Wednesday:", incomplete],
    ["Saturday: 8AM", "Saturday: 10AM", changedServices],
    ["10PM (Bar 11PM)", "11PM (Bar 11PM)", changedServices],
    ["(Bar 11PM)", "(Bar Midnight)", incomplete],
    ["From 8am-3pm", "From 8am-4pm", incomplete],
    ["Sunday: 8AM–8PM", "Sunday: 8AM–1PM", changedServices],
    ["#breakfast", "#drinks", missingBlock],
    ["<footer id=", '<footer style="opacity:0 !important" id=', hiddenHours],
    ["<body>", '<body style="visibility: collapse;">', hiddenHours],
    ["<strong>Hours:", "<strong hidden>Hours:", invisible],
    ['id="block-9"', 'id="block-9" aria-hidden="true"', invisible],
    ["<p>From 8am", '<p class="et_pb_hidden_phone">From 8am', hiddenHours],
    ["<h4>Isabella", '<h4 title="Holiday schedule">Isabella', additionalDisclosure],
    ["<br>Monday", '<br><img alt="Monday closure">Monday', additionalDisclosure],
  ] as const)("rejects %s changed to %s at its corresponding guard", (from, to, expected) => {
    const changed = fixture.replace(from, to);
    expect(changed).not.toBe(fixture);
    expect(() => parse(changed)).toThrow(expected);
  });

  it.each([
    ["<p>Closed after 3pm for a private party</p>", additionalDisclosure],
    ["<p>Christmas Eve dining by appointment</p>", /^Unreviewed qualified closure or service notice\.$/],
    ["<p>Brunch cancelled</p>", additionalDisclosure],
    ["<p>Bar service unavailable</p>", additionalDisclosure],
    ['<script class="js-hours-config" type="application/json">{"sunday":"11:00–14:00"}</script>', competingHours],
    ['<script class="js-hours-config" type="text/data">{"sunday":"11:00–14:00"}</script>', competingHours],
    ["<p>New location: 13 W Patrick Street</p>", additionalDisclosure],
    ["<p>Saturday – 9PM</p>", additionalDisclosure],
    ["<p>12/17 – staff day</p>", additionalDisclosure],
    ['<img alt="Closed due to repairs">', additionalDisclosure],
    ['<span title="Friday bar service suspended"></span>', additionalDisclosure],
    ['<div aria-label="Sunday brunch cancelled"></div>', additionalDisclosure],
    ['<time itemprop="openingHours">Mo-Su</time>', competingHours],
    ['<script type="application/ld+json">{"@graph":[{"openingHours":"Mo-Su 05:00-23:00"}]}</script>', /^Unreviewed structured qualified schedule\.$/],
    ['<footer id="main-footer"><div id="block-9">Competing schedule</div></footer>', missingBlock],
  ] as const)("rejects an additional disclosure at its matching guard: %s", (extra, expected) => {
    expect(() => parse(fixture.replace("</body>", extra + "</body>"))).toThrow(expected);
  });

  function parseObserved(date: string) {
    const clock = date + "T12:48:51.056Z";
    return parseMerchantOfficialHours(source, { url: source.url, observedAt: clock, html: fixture }, new Date(clock));
  }

  it.each([
    ["2026-12-17", "Christmas Eve at the end of the horizon"],
    ["2026-12-25", "Christmas Day at the start of the horizon"],
    ["2026-12-26", "New Year’s Day in the next year"],
    ["2027-11-18", "Thanksgiving at the end of the horizon"],
  ])("holds the dining week observed on %s with %s for dated review", date => {
    expect(() => parseObserved(date)).toThrow(/^Annual closure boundary needs an explicit dated review\.$/);
  });

  it.each([
    ["2026-12-16", "2026-12-23"],
    ["2027-01-02", "2027-01-09"],
    ["2027-03-25", "2027-04-01"], // Easter is a museum-specific boundary.
    ["2027-05-28", "2027-06-04"], // Memorial Day is a Hootch-specific boundary.
  ])("keeps unaffected dining weeks from %s through %s without inventing closures", (date, through) => {
    const row = parseObserved(date);
    expect(row).toMatchObject({ hours: parse().hours, qualification: parse().qualification, coverage_from: date, coverage_through: through });
    expect(row.exceptions).toBeUndefined();
  });

  it("requires the exact registered URL and an eligible observation clock", () => {
    const unapproved = /^Unapproved merchant source or observation\.$/;
    expect(() => parse(fixture, "https://isabellas-tavern.com/menus/")).toThrow(unapproved);
    expect(() => parse(fixture, source.url, "2026-11-30T03:30:00.000Z")).toThrow(unapproved);
  });
});

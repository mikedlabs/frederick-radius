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
    expect(() => validateMerchantHoursArtifact({ ...bundle, places: [stripped] })).toThrow();
  });

  it("keeps review of ordering links independent of the confirmed dining schedule", () => {
    expect(parse(fixture.replace("isabellas-taverna-tapas-bar-new", "new-order-service")).hours).toEqual(parse().hours);
  });

  it.each([
    ["44 N Market Street", "144 N Market Street"], ["21701", "21702"], ["Frederick, MD", "Frederick, VA"],
    ["block-9", "block-8"], ["main-footer", "sidebar"],
    ['rel="canonical" href="https://isabellas-tavern.com/"', 'rel="canonical" href="https://example.com/"'],
    ["<title>Isabella", "<title>Another Isabella"], ["<h4>Isabella", "<h4>Another Isabella"],
    ["Monday–CLOSED", ""], ["Tuesday–Thursday:", "Tuesday–Wednesday:"],
    ["Saturday: 8AM", "Saturday: 10AM"], ["10PM (Bar 11PM)", "11PM (Bar 11PM)"],
    ["(Bar 11PM)", "(Bar Midnight)"], ["From 8am-3pm", "From 8am-4pm"],
    ["Sunday: 8AM–8PM", "Sunday: 8AM–1PM"], ["#breakfast", "#drinks"],
    ["<footer id=", '<footer style="opacity:0 !important" id='], ["<body>", '<body style="visibility: collapse;">'],
    ["<strong>Hours:", "<strong hidden>Hours:"], ['id="block-9"', 'id="block-9" aria-hidden="true"'],
    ["<p>From 8am", '<p class="et_pb_hidden_phone">From 8am'],
    ["<h4>Isabella", '<h4 title="Holiday schedule">Isabella'],
    ["<br>Monday", '<br><img alt="Monday closure">Monday'],
  ])("holds changed identity, duplicate or missing scope for %s", (from, to) => {
    const changed = fixture.replace(from, to);
    expect(changed).not.toBe(fixture);
    expect(() => parse(changed)).toThrow();
  });

  it.each([
    "<p>Closed after 3pm for a private party</p>", "<p>Christmas Eve dining by appointment</p>",
    "<p>Brunch cancelled</p>", "<p>Bar service unavailable</p>",
    '<script class="js-hours-config" type="application/json">{"sunday":"11:00–14:00"}</script>',
    '<script class="js-hours-config" type="text/data">{"sunday":"11:00–14:00"}</script>',
    "<p>New location: 13 W Patrick Street</p>", "<p>Saturday – 9PM</p>",
    "<p>12/17 – staff day</p>", '<img alt="Closed due to repairs">',
    '<span title="Friday bar service suspended"></span>', '<div aria-label="Sunday brunch cancelled"></div>',
    '<time itemprop="openingHours">Mo-Su</time>',
    '<script type="application/ld+json">{"@graph":[{"openingHours":"Mo-Su 05:00-23:00"}]}</script>',
    '<footer id="main-footer"><div id="block-9">Competing schedule</div></footer>',
  ])("holds an additional location, notice or competing schedule", extra => {
    expect(() => parse(fixture.replace("</body>", extra + "</body>"))).toThrow();
  });

  it("requires the exact registered URL and an eligible observation clock", () => {
    expect(() => parse(fixture, "https://isabellas-tavern.com/menus/")).toThrow();
    expect(() => parse(fixture, source.url, "2026-11-30T03:30:00.000Z")).toThrow();
  });
});

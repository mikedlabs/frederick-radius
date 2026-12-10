import { describe, expect, it } from "vitest";
import { parseMerchantOfficialHours } from "../../scripts/lib/merchant-official-hours";
import { MERCHANT_HOURS_SOURCES } from "./merchant-hours";

const source = MERCHANT_HOURS_SOURCES.find(row => row.slug === "k-town-takeout")!;
const observation = "2026-12-10T12:51:09.228Z";
const contact = '<div data-test-tag="text-content-text-item"><div class="bp-text-role-heading6"><p>325 W. 7th St. Frederick, MD 21701<br>Open Monday to Friday 11:00am-8:00pm</p><p>Saturday 10am - 6pm</p><p>(Closed on Sundays)</p></div></div>';
const page = '<head><title>K-town TakeOut</title><link rel="canonical" href="https://k-towntakeout.com"></head><body><h1>K-town TakeOut</h1><a href="https://k-town-takeout-llc.square.site/">Order Now</a>' + contact + '</body>';
const parse = (html: string, url = source.url as string) =>
  parseMerchantOfficialHours(source, { url, html, observedAt: observation }, new Date(observation));

describe("K-town TakeOut single-location schedule", () => {
  it("retains its five weekdays, independent Saturday, explicit closed Sunday and source clock", () => {
    const result = parse(page);
    const weekdays = [{ open: "11:00", close: "20:00" }];
    expect(result.hours).toEqual({ mon: weekdays, tue: weekdays, wed: weekdays, thu: weekdays, fri: weekdays, sat: [{ open: "10:00", close: "18:00" }], sun: [] });
    expect(result.observed_at).toBe(observation);
    expect(result.expires_at).toBe("2026-12-17T12:51:09.228Z");
    expect(parse(page.replace("Saturday 10am - 6pm", "Saturday 10am - 5pm")).hours.sat).toEqual([{ open: "10:00", close: "17:00" }]);
  });

  it.each([
    ["another title", "<title>K-town", "<title>Other"],
    ["wrong location", "325 W. 7th", "325 E. 7th"],
    ["unbound canonical", 'href="https://k-towntakeout.com"', 'href="https://example.org"'],
    ["different merchant order link", "k-town-takeout-llc.square.site", "another-shop.square.site"],
    ["hidden rows", 'class="bp-text-role-heading6"', 'class="bp-text-role-heading6" hidden'],
    ["hidden individual day", "<p>Saturday", '<p class="tw-hidden">Saturday'],
    ["wrong section", "text-content-text-item", "other-item"],
    ["duplicate section", contact, contact + contact],
    ["Sunday omission", "<p>(Closed on Sundays)</p>", ""],
    ["invalid interval", "11:00am-8:00pm", "8pm-11am"],
    ["seasonal qualification", "(Closed on Sundays)", "(Closed on Sundays during summer)"],
    ["new outside closure", "</body>", "<aside>Holiday closure next week</aside></body>"],
    ["changed hours in image", "</body>", '<img alt="Christmas hours 10am to noon"></body>'],
    ["another address", "</body>", "<p>See our other shop at 64 Main Street.</p></body>"],
    ["another week", "</body>", "<div>Monday to Sunday 9am-4pm</div></body>"],
  ])("holds %s", (_reason, original, replacement) => {
    expect(page).toContain(original);
    expect(() => parse(page.replace(original, replacement))).toThrow();
  });

  it("accepts navigation controls labeled Open Menu or Close without changing the week", () => {
    const nav = '<nav aria-label="Open navigation"><button title="Open Menu" aria-label="Open Menu">Open menu</button><button aria-label="Close">Close modal</button></nav>';
    expect(parse(page.replace("</body>", nav + "</body>")).hours).toEqual(parse(page).hours);
  });

  it.each([
    ["block title", 'class="bp-text-role-heading6"', 'class="bp-text-role-heading6" title="Closing at 3pm"'],
    ["weekday aria label", "<p>Saturday", '<p aria-label="Closed this week">Saturday'],
    ["linked image alt within the week", "(Closed on Sundays)", '(Closed on Sundays)<a href="/notice"><img alt="Holiday hours 10am – noon"></a>'],
    ["notice on a navigation control", "</body>", '<nav><button title="Open Menu — Closed Monday">Open menu</button></nav></body>'],
  ])("holds a conflicting %s", (_reason, original, replacement) => {
    expect(page).toContain(original);
    expect(() => parse(page.replace(original, replacement))).toThrow(/Competing K-town/);
  });

  it("holds newly introduced structured hours", () => {
    const structured = '<script type="application/ld+json">{"@type":"Restaurant","openingHours":"Mo 01:00-04:00"}</script>';
    expect(() => parse(page.replace("</head>", structured + "</head>"))).toThrow();
  });

  it("holds an alternate source URL", () => {
    expect(() => parse(page, "https://k-towntakeout.com/menu")).toThrow();
  });
});

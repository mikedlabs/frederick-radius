// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { act, type ReactElement } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Hours } from "@/data/places";
import HoursBlock from "./HoursBlock";
import LiveOpenStatus from "./LiveOpenStatus";
import { parseFcplOfficialHours } from "../../../scripts/lib/fcpl-official-hours";
import { FCPL_HOURS_URL, FCPL_CLOSURES_URL, officialHoursForPlace } from "@/lib/official-hours";
import { placeHoursProvenance } from "@/lib/place-hours-provenance";
import { merchantHoursForPlace, MERCHANT_HOURS_SOURCES, type MerchantHoursArtifact } from "@/lib/merchant-hours";
import { parseMerchantOfficialHours } from "../../../scripts/lib/merchant-official-hours";
const { JSDOM } = createRequire(import.meta.url)("jsdom") as { JSDOM: new (html: string) => { window: { document: Document } } };
const now = new Date("2026-10-12T16:00:00Z");
const artifact = parseFcplOfficialHours(
  { url: FCPL_HOURS_URL, observedAt: "2026-10-12T09:13:00.000Z", html: readFileSync("tests/fixtures/fcpl-hours-index.html", "utf8") },
  { url: FCPL_CLOSURES_URL, observedAt: "2026-10-12T09:18:00.000Z", html: readFileSync("tests/fixtures/fcpl-holiday-closings.html", "utf8") }, now);
const row = artifact.places[1];
const hours = officialHoursForPlace({ slug: row.slug, website: row.source_url, category: "library" }, artifact, now).hours!;
function merchantFixture(slug: string, file: string, observedAt: string, at: Date): MerchantHoursArtifact {
  const source = MERCHANT_HOURS_SOURCES.find((item) => item.slug === slug)!;
  return { schema_version: 1, review: [], places: [parseMerchantOfficialHours(source, {
    url: source.url, html: readFileSync(`tests/fixtures/merchant-hours/${file}.html`, "utf8"), observedAt,
  }, at)] };
}
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mountedRoots: Array<() => void> = [];
/** The block as a visitor sees it once its first effect has run. */
async function mounted(element: ReactElement) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => { root.render(element); });
  mountedRoots.push(() => { act(() => root.unmount()); container.remove(); });
  return { html: container.innerHTML, doc: container };
}
afterEach(() => {
  while (mountedRoots.length) mountedRoots.pop()!();
  vi.useRealTimers();
});

describe("what the server HTML says about today", () => {
  const dinner = [{ open: "16:00", close: "21:00" }];
  // Closed Monday and Tuesday, dinner the rest of the week.
  const dinnerHours: Hours = {
    mon: [], tue: [], wed: dinner, thu: dinner, fri: dinner, sat: [{ open: "11:00", close: "22:00" }], sun: dinner,
  };

  it("paints no today line, trust chip or warning from the build clock", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-10-14T01:50:00Z")); // Tue Oct 13, 9:50 PM ET
    const html = renderToString(<HoursBlock hours={dinnerHours} verified />);
    const doc = new JSDOM(html).window.document;
    expect(doc.querySelector("summary")?.textContent).toBe("Hours");
    expect(html).not.toContain("Hours today");
    expect(html).not.toContain("Checked at source");
    expect(html).not.toContain("Needs a new check");
    expect(html).not.toContain("not current enough");
    // The weekly table is true on any day, so a reader without scripts keeps it.
    expect(doc.querySelector('ul[aria-label="Weekly hours"]')?.children).toHaveLength(7);
    expect(html).toContain("4pm–9pm");
  });

  it("distinguishes the ordinary Friday week from an unconfirmed Christmas visit", async () => {
    vi.useFakeTimers();
    const friday = { fri: [{ open: "10:00", close: "20:00" }] };
    vi.setSystemTime(new Date("2026-12-18T17:00Z"));
    const ordinary = await mounted(<HoursBlock hours={friday} verified hoursCheckedAt="2026-12-18T09:23:31.837Z" />);
    expect(ordinary.doc.querySelector("summary")?.textContent).toContain("Hours today · 10am–8pm");
    expect(ordinary.doc.querySelector('li[aria-current="date"]')?.textContent).toContain("10am–8pm");

    vi.setSystemTime(new Date("2026-12-25T17:00Z"));
    const { doc } = await mounted(<HoursBlock hours={friday} verified hoursCheckedAt="2026-12-19T09:23:31.837Z" />);
    const summary = doc.querySelector("summary");
    expect(summary?.textContent).toContain("Hours not confirmed");
    const chip = summary?.querySelector("[title]");
    expect(chip?.getAttribute("title")).toContain("Christmas Day hours haven’t been confirmed");
    expect(chip?.getAttribute("aria-label")).toContain("Christmas Day hours haven’t been confirmed");
    expect(doc.textContent).toContain("Christmas Day hours haven’t been confirmed");
    expect(doc.querySelector('li[aria-current="date"]')?.textContent).toContain("Hours not confirmed");
    expect(doc.innerHTML).not.toContain("No posted hours");
  });

  it.each([undefined, "2026-10-07T12:59:59Z"])("withholds the daily claim for an undated or expired provider check (%s)", async (hoursCheckedAt) => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-10-14T13:00:00Z"));
    const { doc } = await mounted(<HoursBlock hours={dinnerHours} verified hoursCheckedAt={hoursCheckedAt} />);
    expect(doc.querySelector("summary")?.textContent).toContain("Hours today · Hours not confirmed");
    expect(doc.querySelector("summary")?.textContent).not.toContain("4pm–9pm");
  });

  it("hydrates a Tuesday-night prerender on Wednesday morning with Wednesday's hours and no mismatch", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-10-14T01:50:00Z")); // Tue 9:50 PM ET
    const container = document.createElement("div");
    document.body.append(container);
    const disclosure = <HoursBlock hours={dinnerHours} verified hoursCheckedAt="2026-10-13T14:00:00Z" />;
    container.innerHTML = renderToString(disclosure);
    vi.setSystemTime(new Date("2026-10-14T13:00:00Z")); // Wed 9:00 AM ET
    const recoverable: unknown[] = [];
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(container, disclosure, {
        onRecoverableError: (error) => { recoverable.push(error); },
      });
    });
    expect(recoverable).toEqual([]);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
    expect(container.querySelector("summary")?.textContent).toContain("Hours today · 4pm–9pm");
    act(() => root!.unmount());
    container.remove();
  });
});

describe("official hours detail display", () => {
  it("shows today's dated closure, the unmodified normal week, and both actual official source links", async () => {
    vi.useFakeTimers(); vi.setSystemTime(now);
    const { html } = await mounted(<HoursBlock hours={hours} verified provenance="Hours from Frederick County Public Libraries." />);
    expect(html).toContain("Hours today · Closed");
    expect(html).toContain("Libraries Closed - Staff Development Day");
    expect(html).toContain("10am–9pm");
    expect(html).toContain('href="https://www.fcpl.org/branches-hours/c-burr-artz-public-library"');
    expect(html).toContain('href="https://www.fcpl.org/holiday-closings"');
    expect(html).not.toContain("Hours from Google");
  });
  it("labels a retained long-session schedule as unconfirmed after expiry", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-10-19T16:00:00Z"));
    const { html } = await mounted(<HoursBlock hours={hours} verified />);
    expect(html).toContain("Hours today · Hours not confirmed");
    expect(html).toContain("not current enough to confirm a visit");
  });
});


describe("merchant hours", () => {
  it("renders merchant provenance from its own source and observation, distinct from library evidence", () => {
    const at = new Date("2026-10-20T16:00:00Z");
    vi.useFakeTimers(); vi.setSystemTime(at);
    const source = MERCHANT_HOURS_SOURCES.find(item => item.slug === "thai-meric-eatery-bar-frederick")!;
    // Offline replay of the saved source fixture at its original observation.
    const merchantRow = parseMerchantOfficialHours(source, {
      url: source.url,
      html: readFileSync("tests/fixtures/merchant-hours/thai-meric-eatery-bar-frederick.html", "utf8"),
      observedAt: "2026-10-20T11:42:21.627Z",
    }, at);
    const data: MerchantHoursArtifact = { schema_version: 1, places: [merchantRow], review: [] };
    const merchantHours = merchantHoursForPlace({ slug: "thai-meric-eatery-bar-frederick", category: "restaurant", website: "https://www.thaimeric.com/" }, data, at).hours;
    expect(merchantRow).toBeDefined();
    expect(merchantHours).toBeDefined();
    expect(merchantHours?._official).toMatchObject({ source_name: merchantRow.source_name, source_url: merchantRow.source_url, observed_at: merchantRow.observed_at });
    const merchantProvenance = placeHoursProvenance({ hours: merchantHours, hours_source: "first_party", hours_updated_at: "2026-10-20T15:59:00Z" });
    const merchantHtml = renderToStaticMarkup(<HoursBlock hours={merchantHours!} verified provenance={merchantProvenance} />);
    expect(merchantHtml).toContain("Hours from Thai Meric Eatery &amp; Bar, observed Oct 20, 2026 at 7:42 AM ET.");
    expect(merchantHtml).toContain(`href="${merchantRow.source_url}"`);
    expect(merchantHtml).not.toContain("Frederick County Public Libraries");
    expect(merchantHtml).not.toContain("confirmed today");
    const libraryProvenance = placeHoursProvenance({ hours, hours_source: "first_party" }, now.getTime());
    const libraryHtml = renderToStaticMarkup(<HoursBlock hours={hours} verified provenance={libraryProvenance} />);
    expect(libraryHtml).toContain("Hours from Frederick County Public Libraries, observed Oct 12, 2026 at 5:13 AM ET.");
    expect(libraryHtml).toContain("Official branch hours");
    expect(libraryHtml).not.toContain("Thai Meric");
  });

  it("labels the exact merchant week and links its real source without inventing a library closure calendar", () => {
    const at = new Date("2026-10-19T23:30:00Z");
    vi.useFakeTimers(); vi.setSystemTime(at);
    // Immutable approved source replay; the current publication may be held.
    const data = merchantFixture("brewers-alley-frederick", "brewers-alley", "2026-10-19T23:24:49.283Z", at);
    const schedule = merchantHoursForPlace({ slug: "brewers-alley-frederick", category: "restaurant", website: "https://brewers-alley.com/" }, data, at).hours!;
    expect(schedule).toBeDefined();
    const html = renderToStaticMarkup(<HoursBlock hours={schedule} verified />);
    expect(html).toContain("2026-10-19 through 2026-10-25");
    expect(html).toContain('href="https://brewers-alley.com/"');
    expect(html).toContain("Official business hours");
    expect(html).not.toContain("FCPL");
  });
  it.each([
    ["brewers-alley-frederick", "brewers-alley", "2026-10-19T23:24:49.283Z"],
    ["gravel-and-grind-frederick", "gravel-and-grind", "2026-10-19T23:24:50.964Z"],
  ])("withholds %s's retained approved schedule after a failed verification, leaving the status line its only hours voice", (slug, file, observedAt) => {
    const at = new Date("2026-10-20T12:00:00Z");
    vi.useFakeTimers(); vi.setSystemTime(at);
    const data = merchantFixture(slug, file, observedAt, at);
    data.review.push({ slug, checked_at: "2026-10-20T09:32:45.347Z", reason: "source_unavailable" });
    const source = MERCHANT_HOURS_SOURCES.find((item) => item.slug === slug)!;
    const result = merchantHoursForPlace({ slug, category: source.category, website: source.url }, data, at);
    // No hours means no HoursBlock: the page renders none, and the status
    // line carries the caveat. A withheld schedule publishes no observation
    // date, so the page passes none and the caveat stands alone.
    expect(result).toEqual({ enrolled: true });
    expect(data.places[0].observed_at).toBe(observedAt);
    const hero = renderToStaticMarkup(<LiveOpenStatus hours={result.hours} verified={false} initial={{ state: "unknown" }} hoursCheckedAt={undefined} />);
    expect(hero).toContain("Hours not recently confirmed");
    expect(hero).not.toContain("data-place-status-line");
    expect(hero).not.toContain("Check with the business");
    expect(hero).not.toContain("Official business hours");
  });
});

describe("status line answer and caveat", () => {
  it("holds a confirmed state out of the server HTML, with no date beside the placeholder", () => {
    // The baked state can be hours old on a cached page. The mounted line is
    // covered in LiveOpenStatus.browser.spec.tsx.
    vi.useFakeTimers(); vi.setSystemTime(now);
    const html = renderToStaticMarkup(<LiveOpenStatus hours={hours} verified initial={{ state: "open", closesAt: "21:00", closingSoon: false }} hoursCheckedAt="2026-10-12T09:13:00.000Z" />);
    expect(html).not.toContain("Open until");
    expect(html).toContain("data-place-status-pending");
    expect(html).not.toContain("data-place-status-line");
    expect(html).not.toContain("Hours not recently confirmed");
  });
  it("keeps the unconfirmed caveat with a plain date of the last hours check", () => {
    const html = renderToStaticMarkup(<LiveOpenStatus verified={false} initial={{ state: "unknown" }} hoursCheckedAt="2026-08-22T08:01:01.244Z" />);
    const doc = new JSDOM(html).window.document;
    const line = doc.querySelector("[data-place-status-line]")!;
    expect(line.firstElementChild?.textContent).toBe("Hours not recently confirmed");
    expect(line.lastElementChild?.textContent).toBe("Hours last checked Aug 22, 2026");
    // Never the green "checked at source" badge beside an unconfirmed caveat.
    expect(html).not.toContain("checked at source");
    expect(html).not.toContain("--app-forest-text");
  });
  it("prints a padded midnight-UTC check on the day it records", () => {
    const html = renderToStaticMarkup(<LiveOpenStatus verified={false} initial={{ state: "unknown" }} hoursCheckedAt="2026-08-22T00:00:00.000Z" />);
    expect(html).toContain("Hours last checked Aug 22, 2026");
  });
  it("prints the caveat alone when no hours check date exists", () => {
    const html = renderToStaticMarkup(<LiveOpenStatus verified={false} initial={{ state: "unknown" }} />);
    expect(html).toContain("Hours not recently confirmed");
    expect(html).not.toContain("data-place-status-line");
  });
});

describe("qualified official schedules", () => {
  const checkedAt = new Date("2026-10-23T16:00:00Z");
  const museum: Hours = {
    mon: [], tue: [], wed: [{ open: "10:00", close: "17:00" }],
    thu: [{ open: "10:00", close: "17:00" }], fri: [{ open: "10:00", close: "17:00" }],
    sat: [{ open: "10:00", close: "17:00" }], sun: [{ open: "11:00", close: "17:00" }],
    _official: {
      kind: "merchant", schedule_kind: "weekly", slug: "demonstration-museum",
      source_name: "Demonstration museum", source_url: "https://example.org/museum-hours",
      observed_at: "2026-10-23T11:00:00Z", expires_at: "2026-10-30T11:00:00Z",
      coverage_from: "2026-10-23", coverage_through: "2026-10-29", exceptions: [],
      qualification: {
        scope: "venue", label: "Museum hours", usage: "display_only",
        note: "Last admission is at 4:30pm. The museum closes at 5pm.",
      },
    },
  };

  it("keeps the admission qualification visible before expansion and separates it from the closing time", async () => {
    vi.useFakeTimers(); vi.setSystemTime(checkedAt);
    const { html, doc } = await mounted(<HoursBlock hours={museum} verified />);
    const section = doc.querySelector('section[aria-label="Museum hours"]')!;
    const note = section.querySelector("p")!;
    expect(note.textContent).toBe("Last admission is at 4:30pm. The museum closes at 5pm.");
    expect(note.closest("details")).toBeNull();
    expect(doc.querySelector("details")?.hasAttribute("open")).toBe(false);
    expect(doc.querySelector("summary")?.textContent).toContain("Museum hours today · 10am–5pm");
    expect(html).toContain("Checked at source");
    expect(html).not.toContain("Unconfirmed");
    expect(html).not.toContain("not current enough");
    expect(html).not.toContain("needs a new source check");
    expect(html).not.toContain("10am–4:30pm");
    expect(doc.querySelector('ul[aria-label="Museum hours by day"]')?.children).toHaveLength(7);
  });

  it("keeps scoped kitchen hours checked without claiming the restaurant is closed outside those hours", async () => {
    vi.useFakeTimers(); vi.setSystemTime(checkedAt);
    const kitchen: Hours = {
      ...museum, fri: [{ open: "16:00", close: "21:00" }],
      _official: { ...museum._official!, qualification: {
        scope: "kitchen", label: "Kitchen hours", usage: "display_only",
        note: "The kitchen follows this schedule. Bar hours may differ.",
      } },
    };
    const { html, doc } = await mounted(<HoursBlock hours={kitchen} verified />);
    expect(html).toContain("Kitchen hours today · 4pm–9pm");
    expect(html).toContain("Checked at source");
    expect(doc.querySelector("summary")?.textContent).not.toContain("Closed");
    const hero = renderToStaticMarkup(<LiveOpenStatus hours={kitchen} verified initial={{ state: "closed" }} />);
    expect(hero).toContain("Venue opening not confirmed");
    expect(hero).not.toContain("Hours not recently confirmed");
    expect(hero).not.toContain("Closed");
  });

  it("withholds an expired today's schedule without hiding its qualification or erasing the posted week", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-10-30T16:00:00Z"));
    const { html } = await mounted(<HoursBlock hours={museum} verified />);
    expect(html).toContain("Museum hours today · Hours not confirmed");
    expect(html).toContain("Needs a new check");
    expect(html).toContain("This posted schedule needs a new source check.");
    expect(html).toContain("Last admission is at 4:30pm. The museum closes at 5pm.");
    expect(html).toContain("10am–5pm");
    expect(html).not.toContain("Checked at source");
    expect(html).not.toContain("No posted hours");
  });

  it("keeps the qualification note in the server HTML and waits for the clock to call it previously posted", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-10-30T16:00:00Z"));
    const html = renderToString(<HoursBlock hours={museum} verified />);
    expect(html).toContain("Last admission is at 4:30pm. The museum closes at 5pm.");
    expect(new JSDOM(html).window.document.querySelector("summary")?.textContent).toBe("Museum hours");
    expect(html).not.toContain("Previously posted");
    expect(html).not.toContain("Needs a new check");
  });

  it("does not expose a stale server open claim before hydration for display-only schedules", () => {
    const html = renderToStaticMarkup(<LiveOpenStatus hours={museum} verified initial={{ state: "open", closesAt: "17:00", closingSoon: false }} />);
    expect(html).toContain("Venue opening not confirmed");
    expect(html).not.toContain("Open now");
    expect(html).not.toContain("Closes");
  });
});

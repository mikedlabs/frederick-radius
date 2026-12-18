// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildHorizonBounds } from "@/lib/eventHorizon";
import { easternDayKey } from "@/lib/tz";
import TodayEventsRecovery, {
  TodayEventsRecoveryView,
} from "./TodayEventsRecovery";

const event = {
  slug: "alive-at-five-2026-08-27",
  title: "Alive @ Five · Kate Cosentino",
  venue: "Carroll Creek Amphitheater",
  municipality: "frederick",
  time: "5:00 PM",
  moment: "Tonight" as const,
  image: null,
  free: false,
};

describe("TodayEventsRecoveryView", () => {
  it("restores a current event pick when the server snapshot missed", () => {
    const html = renderToStaticMarkup(
      createElement(TodayEventsRecoveryView, {
        response: { partial: false, events: [event] },
      }),
    );

    expect(html).toContain("Alive @ Five · Kate Cosentino");
    expect(html).toContain('href="/events/alive-at-five-2026-08-27"');
    expect(html).toContain("1 event pick today · 1 event pick tonight · Whole county");
    expect(html).toContain('data-today-event-recovery="true"');
  });

  it("shows the original check on first paint and rejects a check after the selection clock", () => {
    const nowMs = Date.parse("2026-08-27T18:00:00Z");
    const firstPaint = (checkedAt: string) => renderToStaticMarkup(
      createElement(TodayEventsRecoveryView, { response: {
        nowMs, partial: false, events: [{ ...event, sourceLabel: "Downtown Frederick Partnership", checkedAt }],
      } }),
    );
    expect(firstPaint("2026-08-27T16:00:00Z")).toContain("Event checked 2h ago");
    expect(firstPaint("2026-08-27T18:00:00.001Z")).toContain("Check time with organizer");
  });

  it("associates each showtime and its own ticket status with its event link", () => {
    const show = { ...event, title: "Irish Christmas in America", venue: "New Spire Arts" };
    const html = renderToStaticMarkup(createElement(TodayEventsRecoveryView, {
      response: { partial: false, events: [
        { ...show, slug: "matinee", time: "2:00 PM", moment: "Later", ticket_status: "sold_out" },
        { ...show, slug: "evening", time: "7:30 PM", ticket_status: "check_tickets" },
      ], tomorrow: { ...show, slug: "tomorrow", time: "2:00 PM" } },
    }));
    const doc = new DOMParser().parseFromString(html, "text/html");
    const choices = Array.from(doc.querySelectorAll("article a"), link => [
      link.getAttribute("href"),
      link.getAttribute("aria-describedby")!.split(" ").map(id => doc.getElementById(id)!.textContent).join(" ").replace(/\s+/g, " "),
    ]);
    expect(choices).toEqual([
      ["/events/matinee", "2:00 PM Sold out New Spire Arts"],
      ["/events/evening", "7:30 PM New Spire Arts"],
      ["/events/tomorrow", "2:00 PM New Spire Arts"],
    ]);
    expect(doc.querySelectorAll("article > button[data-save-appearance=plain]")).toHaveLength(3);
  });

  it("states that it is checking instead of claiming there are no events", () => {
    const html = renderToStaticMarkup(
      createElement(TodayEventsRecoveryView, { response: null }),
    );

    expect(html).toContain("Updating today&#x27;s event picks");
    expect(html).not.toContain("No events are on the calendar");
    expect(html).toContain('href="/events"');
    expect(html).not.toContain("Refreshing current picks");
  });

  it("names a failed recovery instead of looking stuck", () => {
    const html = renderToStaticMarkup(
      createElement(TodayEventsRecoveryView, {
        response: null,
        failed: true,
      }),
    );

    expect(html).toContain("Event picks are unavailable here");
    expect(html).not.toContain("Updating today&#x27;s event picks");
  });

  it("distinguishes a healthy empty shortlist from a failed archive read", () => {
    const html = renderToStaticMarkup(
      createElement(TodayEventsRecoveryView, {
        response: { events: [], partial: false },
      }),
    );

    expect(html).toContain("There are no event picks for the rest of today.");
    expect(html).not.toContain("Event picks are unavailable here");
  });

  it.each([
    ["2026-11-01T05:30:00Z", ["2026-10-30", "2026-10-31", "2026-11-01"],
      ["Friday, October 30, 2026", "Saturday, October 31, 2026", "Sunday, November 1, 2026"]],
    ["2026-11-01T06:30:00Z", ["2026-10-30", "2026-10-31", "2026-11-01"],
      ["Friday, October 30, 2026", "Saturday, October 31, 2026", "Sunday, November 1, 2026"]],
    ["2027-03-14T07:30:00Z", ["2027-03-12", "2027-03-13", "2027-03-14"],
      ["Friday, March 12, 2027", "Saturday, March 13, 2027", "Sunday, March 14, 2027"]],
    ["2028-01-01T02:00:00Z", ["2027-12-31", "2028-01-01", "2028-01-02"],
      ["Friday, December 31, 2027", "Saturday, January 1, 2028", "Sunday, January 2, 2028"]],
  ] as const)("renders native, day-specific links and a separate entire weekend at %s", (clock, dates, labels) => {
    const friday = easternDayKey(new Date(buildHorizonBounds(new Date(clock)).weekendStart));
    const html = renderToStaticMarkup(createElement(TodayEventsRecoveryView, {
      response: { events: [], partial: false }, weekendFriday: friday, eventsHref: "/events?in=brunswick",
    }));
    const doc = new DOMParser().parseFromString(html, "text/html");
    const nav = doc.querySelector('nav[aria-label="Weekend events"]')!;
    const links = Array.from(nav.querySelectorAll("a"));
    expect(links.map(link => link.getAttribute("href"))).toEqual([
      ...dates.map(date => `/events?in=brunswick&d=${date}`), "/events?in=brunswick&when=weekend",
    ]);
    expect(links.map(link => link.getAttribute("aria-label"))).toEqual([
      ...labels.map(label => `Events on ${label}`), `All weekend events from ${labels[0]} evening through ${labels[2]}`,
    ]);
    expect(Array.from(nav.querySelectorAll("time"), time => time.dateTime)).toEqual(dates);
    for (const [i, date] of dates.entries()) {
      if (!i || date.slice(0, 7) !== dates[i - 1].slice(0, 7)) {
        expect(links[i].textContent).toContain(labels[i].split(", ")[1].slice(0, 3));
      }
    }
    expect(nav.querySelector("a a, [aria-hidden=true] a")).toBeNull();
    expect(doc.querySelector("[role=status]")?.textContent).toBe("There are no event picks for the rest of today.");
  });

  it.each([
    [false, "/events?in=brunswick&lens=today", "All events today"],
    [true, "/events?in=brunswick&lens=today&tod=evening", "All events tonight"],
  ] as const)("opens the board's matching time filter for evening=%s", (evening, href, label) => {
    const html = renderToStaticMarkup(createElement(TodayEventsRecoveryView, {
      response: { events: [event], partial: false }, evening, eventsHref: "/events?in=brunswick",
    }));
    const link = new DOMParser().parseFromString(html, "text/html").querySelector("header a")!;
    expect(link.getAttribute("href")).toBe(href);
    expect(link.getAttribute("aria-label")).toBe(label);
  });

  it("keeps the time, action and separate save target for each day without a redundant plot", () => {
    const html = renderToStaticMarkup(createElement(TodayEventsRecoveryView, {
      response: { events: [{ ...event, endTime: "8:00 PM" }], partial: false,
        tomorrow: { ...event, slug: "day-two", time: "3:00 PM" } },
      evening: true,
    }));
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(Array.from(doc.querySelectorAll("h2"), node => node.textContent)).toEqual(["Tonight", "Tomorrow"]);
    expect(doc.querySelector("article")?.textContent).toContain("5:00 PM–8:00 PM");
    expect(doc.querySelector('a[href="/events/day-two"]')?.textContent).toContain("3:00 PM");
    expect(doc.querySelectorAll("article > button[data-save-appearance=plain]")).toHaveLength(2);
    expect(doc.querySelector("a button, [data-event-start-scale]")).toBeNull();
  });

  it.each(["/events?in=brunswick", "/events?in=brunswick&d=2026-11-28", "/events?in=brunswick&when=weekend"])("keeps focus on %s as timed picks replace a pending brief", async (href) => {
    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);
    const shared = { weekendFriday: "2026-11-27", eventsHref: "/events?in=brunswick" };
    try {
      await act(async () => root.render(createElement(TodayEventsRecoveryView, { ...shared, response: null })));
      const action = container.querySelector<HTMLAnchorElement>(`a[href="${href}"]`)!;
      action.focus();
      expect(document.activeElement).toBe(action);
      await act(async () => root.render(createElement(TodayEventsRecoveryView, { ...shared, response: { events: [event], partial: false } })));
      expect(container.textContent).toContain(event.title);
      const readyHref = href === shared.eventsHref ? `${href}&lens=today` : href;
      expect(container.querySelector(`a[href="${readyHref}"]`)).toBe(action);
      expect(document.activeElement).toBe(action);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("counts an open on every later event row", () => {
    const later = { ...event, slug: "later-pick-2026-08-27", title: "Later pick", time: "8:00 PM" };
    const html = renderToStaticMarkup(
      createElement(TodayEventsRecoveryView, {
        response: { partial: false, events: [event, later] },
      }),
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    const row = doc.querySelector('article[data-today-event-row="row"][data-decision-id="later-pick-2026-08-27"]');
    expect(row).not.toBeNull();
    expect(row!.getAttribute("data-decision-surface")).toBe("today");
    const link = row!.querySelector('a[href="/events/later-pick-2026-08-27"]');
    expect(link?.getAttribute("data-decision-action")).toBe("open");
  });

  it("gives every later event row the shared press target and one direct face", () => {
    const later = { ...event, slug: "later-pick-2026-08-27", title: "Later pick", time: "8:00 PM" };
    const html = renderToStaticMarkup(
      createElement(TodayEventsRecoveryView, {
        response: { partial: false, events: [event, later] },
      }),
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    const link = doc.querySelector(
      'article[data-today-event-row="row"] a[href="/events/later-pick-2026-08-27"]',
    );
    expect(link).not.toBeNull();
    expect(link!.getAttribute("data-press-target")).toBe("card");
    // The link's hit rectangle stays still; exactly one direct child moves.
    expect(link!.querySelectorAll(":scope > [data-press-face]")).toHaveLength(1);
    expect(link!.children).toHaveLength(1);
    expect(link!.querySelector("[data-press-face]")!.textContent).toContain("Later pick");
  });

  it("keeps partial coverage explicit when usable rows survive", () => {
    const html = renderToStaticMarkup(
      createElement(TodayEventsRecoveryView, {
        response: { events: [event], partial: true },
      }),
    );

    expect(html).toContain("Partial coverage");
    expect(html).toContain("Alive @ Five · Kate Cosentino");
  });
});

describe("TodayEventsRecovery", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("rejects a malformed optional presenter instead of rendering an invalid identity", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true,
      json: async () => ({ partial: false, events: [{ ...event, presenter: 42 }] }) });
    vi.stubGlobal("fetch", fetchMock);
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => root.render(createElement(TodayEventsRecovery)));
      await vi.waitFor(() => expect(container.textContent).toContain("Event picks are unavailable here"));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(container.querySelector(`a[href="/events/${event.slug}"]`)).toBeNull();
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("recovers one card with independent showtime links and suppresses repeated slugs tomorrow", async () => {
    const first = { slug: event.slug, starts_at: "2026-08-27T21:00:00Z", time: event.time };
    const second = { slug: "later", starts_at: "2026-08-28T00:00:00Z", time: "8:00 PM", ticket_status: "sold_out" };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ partial: false,
        events: [{ ...event, showtimes: [first, second] }],
        tomorrow: { ...event, slug: "later", moment: "Later" },
      }),
    }));
    const { container, root } = await mountRecovery();
    try {
      await vi.waitFor(() => expect(container.querySelectorAll("[data-showtime-card]")).toHaveLength(1));
      const card = container.querySelector("[data-showtime-card]")!;
      const rows = card.querySelectorAll("[data-showtime]");
      expect(rows).toHaveLength(2);
      expect(card.querySelectorAll('a[href^="/events/"]')).toHaveLength(2);
      expect(Array.from(rows, row => {
        const link = row.querySelector('a[href^="/events/"]');
        return {
          slug: row.getAttribute("data-showtime"),
          href: link?.getAttribute("href"),
          time: link?.querySelector("time")?.textContent,
          badge: link?.querySelector("[data-sold-out]")?.textContent,
        };
      })).toEqual([
        { slug: first.slug, href: `/events/${first.slug}`, time: first.time, badge: undefined },
        { slug: second.slug, href: `/events/${second.slug}`, time: second.time, badge: "Sold out" },
      ]);
      expect(card.querySelectorAll("[data-sold-out]")).toHaveLength(1);
      expect(container.querySelector('[aria-label="Tomorrow"]')).toBeNull();
    } finally { await act(async () => root.unmount()); }
  });

  it.each([
    { slug: "../other" }, { slug: event.slug }, { time: "7:00 PM" },
    { starts_at: "2026-08-29T00:00Z" }, { ticket_status: "yes" }, { price: {} },
  ])("rejects a malformed performance before rendering a link (%o)", async patch => {
    const first = { slug: event.slug, starts_at: "2026-08-27T21:00:00Z", time: event.time };
    const second = { slug: "later", starts_at: "2026-08-28T00:00:00Z", time: "8:00 PM", ...patch };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ partial: false, events: [{ ...event, showtimes: [first, second] }] }),
    }));
    const { container, root } = await mountRecovery();
    try {
      await vi.waitFor(() => expect(container.textContent).toContain("Event picks are unavailable here"));
      expect(container.querySelector('a[href^="/events/"]')).toBeNull();
    } finally { await act(async () => root.unmount()); }
  });

  it("recovers a sellout without treating unknown ticket data on another showing as a sellout", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ partial: false, events: [
        { ...event, ticket_status: { sold_out: true } },
        { ...event, slug: "later", time: "8:00 PM", ticket_status: "sold_out" },
      ] }),
    }));
    const { container, root } = await mountRecovery();
    try {
      await vi.waitFor(() => expect(container.querySelector('a[href="/events/later"] [data-sold-out]')?.textContent).toBe("Sold out"));
      expect(container.querySelectorAll("[data-sold-out]")).toHaveLength(1);
      expect(container.querySelector(`a[href="/events/${event.slug}"]`)?.textContent).toContain(event.time);
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("recovers without consuming the explicit refresh allowance", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ partial: false, events: [event] }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const container = document.createElement("div");
    const root = createRoot(container);

    await act(async () => {
      root.render(createElement(TodayEventsRecovery));
    });
    await vi.waitFor(() => {
      expect(container.textContent).toContain("Alive @ Five · Kate Cosentino");
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/today/events",
      expect.objectContaining({ cache: "no-store" }),
    );

    await act(async () => root.unmount());
  });
});


// These tests deliberately use transports that ignore AbortSignal. They prove
// the hydrated component's wait bound, not Next ISR or server cancellation.
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function mountRecovery() {
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => root.render(createElement(TodayEventsRecovery)));
  return { container, root };
}

async function advanceRecovery(ms: number) {
  await act(async () => vi.advanceTimersByTimeAsync(ms));
}

describe("TodayEventsRecovery attempt deadline", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each(["fetch", "body"] as const)(
    "retries a stalled %s within the existing two-attempt limit and ignores its late result",
    async (phase) => {
      vi.useFakeTimers();
      const pending = deferred<unknown>();
      const fetchMock = vi.fn()
        .mockImplementationOnce(() => phase === "fetch"
          ? pending.promise
          : Promise.resolve({ ok: true, json: () => pending.promise }))
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ partial: true, events: [event] }),
        });
      vi.stubGlobal("fetch", fetchMock);
      const { container, root } = await mountRecovery();
      try {
        const firstSignal = fetchMock.mock.calls[0][1].signal as AbortSignal;
        await advanceRecovery(3_999);
        expect(firstSignal.aborted).toBe(false);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(container.textContent).toContain("Updating today's event picks");
        await advanceRecovery(1);
        expect(firstSignal.aborted).toBe(true);
        await advanceRecovery(749);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await advanceRecovery(1);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(container.textContent).toContain(event.title);
        expect(container.textContent).toContain("Partial coverage");
        expect(fetchMock.mock.calls[1][1].signal.aborted).toBe(false);
        for (const [url, init] of fetchMock.mock.calls) {
          expect(url).toBe("/api/today/events");
          expect(init).toMatchObject({ cache: "no-store", headers: { Accept: "application/json" } });
        }
        const late = { partial: false, events: [{ ...event, title: "Abandoned old response" }] };
        await act(async () => {
          pending.resolve(phase === "fetch" ? { ok: true, json: async () => late } : late);
          await Promise.resolve();
        });
        expect(container.textContent).toContain(event.title);
        expect(container.textContent).not.toContain("Abandoned old response");
        expect(container.textContent).toContain("Partial coverage");
      } finally {
        await act(async () => root.unmount());
      }
      // Mounted Next links can own idle timers. After unmount, neither those
      // timers nor the abandoned recovery attempt may remain alive.
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it.each(["fetch", "body"] as const)(
    "ends as unavailable after two stalled %s attempts, never as an empty calendar",
    async (phase) => {
      vi.useFakeTimers();
      const pending = deferred<unknown>();
      const fetchMock = vi.fn().mockImplementation(() => phase === "fetch"
        ? pending.promise
        : Promise.resolve({ ok: true, json: () => pending.promise }));
      vi.stubGlobal("fetch", fetchMock);
      const { container, root } = await mountRecovery();
      try {
        await advanceRecovery(4_000);
        await advanceRecovery(750);
        await advanceRecovery(4_000);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(fetchMock.mock.calls.every((call) => call[1].signal.aborted)).toBe(true);
        expect(container.textContent).toContain("Event picks are unavailable here");
        expect(container.textContent).not.toContain("Updating today's event picks");
        expect(container.textContent).not.toContain("There are no event picks for the rest of today.");
        expect(container.querySelector('a[href="/events"]')).not.toBeNull();
        // A late rejected body/fetch remains handled after both deadlines.
        await act(async () => {
          pending.reject(new Error("Transport rejected after deadline"));
          await Promise.resolve();
        });
        await advanceRecovery(20_000);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(container.textContent).toContain("Event picks are unavailable here");
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        await act(async () => root.unmount());
      }
    },
  );

  it.each(["fetch", "body"] as const)(
    "cancels a pending %s on unmount without waiting for a cooperative transport or starting a retry",
    async (phase) => {
      vi.useFakeTimers();
      const pending = deferred<unknown>();
      const fetchMock = vi.fn().mockImplementation(() => phase === "fetch"
        ? pending.promise
        : Promise.resolve({ ok: true, json: () => pending.promise }));
      vi.stubGlobal("fetch", fetchMock);
      const { container, root } = await mountRecovery();
      const signal = fetchMock.mock.calls[0][1].signal as AbortSignal;
      await act(async () => root.unmount());
      expect(signal.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
      await act(async () => {
        pending.reject(new Error("Transport rejected after unmount"));
        await Promise.resolve();
      });
      await advanceRecovery(20_000);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(container.textContent).toBe("");
    },
  );

  it("clears the retry delay on unmount after a degraded empty response", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ partial: true, events: [] }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { root } = await mountRecovery();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
    await advanceRecovery(20_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(["http", "invalid", "rejected"] as const)(
    "preserves one-attempt failure for a completed %s error",
    async (failure) => {
      vi.useFakeTimers();
      const fetchMock = vi.fn().mockImplementation(async () => {
        if (failure === "rejected") throw new Error("Offline");
        return {
          ok: failure !== "http",
          json: async () => ({ partial: false, events: [{ invalid: true }] }),
        };
      });
      vi.stubGlobal("fetch", fetchMock);
      const { container, root } = await mountRecovery();
      try {
        await advanceRecovery(20_000);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(container.textContent).toContain("Event picks are unavailable here");
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        await act(async () => root.unmount());
      }
    },
  );

  it.each([
    { response: { partial: false, events: [] }, text: "There are no event picks for the rest of today." },
    { response: { partial: true, events: [event] }, text: "Partial coverage" },
  ])("keeps completed response semantics: $text", async ({ response, text }) => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => response });
    vi.stubGlobal("fetch", fetchMock);
    const { container, root } = await mountRecovery();
    try {
      await advanceRecovery(20_000);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(container.textContent).toContain(text);
      expect(container.textContent).not.toContain("Event picks are unavailable here");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("preserves the existing two attempts for repeated degraded empty responses", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ partial: true, events: [] }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { container, root } = await mountRecovery();
    try {
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await advanceRecovery(750);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(container.textContent).toContain("Event picks are unavailable here");
      expect(container.textContent).not.toContain("There are no event picks for the rest of today.");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      await act(async () => root.unmount());
    }
  });
});


describe("Today recovery optional visual compatibility", () => {
  beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it.each([
    { label: "older cached response", visual: undefined },
    { label: "malformed optional visual", visual: { src: 42, caption: "Unknown" } },
    { label: "unapproved paid proxy", visual: { src: "/api/place-photo?name=unapproved", key: "unapproved",
      caption: "Unknown", presentation: "photo" } },
  ])("keeps event facts usable for $label without retrying or using the legacy image", async ({ visual }) => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ partial: true,
      events: [{ ...event, presenter: "Fixture presenter", image: "https://unapproved.test/legacy.jpg", visual }] }) });
    vi.stubGlobal("fetch", fetchMock);
    const { container, root } = await mountRecovery();
    try {
      await vi.waitFor(() => expect(container.querySelector(`a[href="/events/${event.slug}"]`)).not.toBeNull());
      expect(container.textContent).toContain(`Fixture presenter: ${event.title}`);
      expect(container.textContent).toContain("Partial coverage");
      expect(container.querySelector("img")).toBeNull();
      expect(container.querySelector("[data-event-photo-credit]")).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(container.textContent).not.toContain("Event picks are unavailable here");
    } finally { await act(async () => root.unmount()); }
  });

  it("keeps pick order and renders approved imagery on a later row", () => {
    const later = { ...event, slug: "later-event", visual: { src: "/images/places/baker-park-detail.jpg",
      key: "radius-baker-park-bandshell", caption: "Venue · Baker Park", presentation: "photo" as const } };
    const html = renderToStaticMarkup(createElement(TodayEventsRecoveryView, {
      response: { partial: false, events: [event, later] },
    }));
    expect(html.indexOf(`/events/${event.slug}`)).toBeLessThan(html.indexOf("/events/later-event"));
    expect(html.match(/<img/g)).toHaveLength(1);
    expect(html).toContain("Venue · Baker Park");
  });
});

import { describe, expect, it, vi } from "vitest";
import {
  fetchWeinbergEventsResult,
  parseWeinbergEventPage,
} from "../scripts/lib/weinberg-events";

const SOURCE = "https://weinbergcenter.org/performances/";

function card(
  title: string,
  date: string,
  time: string,
  slug: string,
): string {
  return `
    <article class="js-post" data-found-posts="3">
      <a href="https://weinbergcenter.org/shows/${slug}/">
        <h4 class="show-title">${title}</h4>
      </a>
      <div class="performance">
        <p class="show-date">${date}</p>
        <p class="show-time">${time}</p>
      </div>
    </article>`;
}

function page(found: number, cards: string): string {
  return `<span id="query-info" data-found-posts="${found}"></span>${cards}`;
}

function landing(pageSize = 2): string {
  const placeholders = Array.from(
    { length: pageSize },
    (_, index) => `<article class="js-post" data-index="${index}"></article>`,
  ).join("");
  return `
    <div class="js-post-container" data-post-type="shows">${placeholders}</div>
    <input id="more_posts_nonce" value="reviewed-nonce" />`;
}

function response(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("official Weinberg event pagination", () => {
  it("parses publisher titles, detail links, and Frederick wall-clock times", () => {
    const parsed = parseWeinbergEventPage(
      page(
        2,
        card(
          "The Hot Sardines",
          "Friday October 9, 2026",
          "8:00 PM",
          "the-hot-sardines",
        ) +
          card(
            "Winter performance",
            "Saturday November 7, 2026",
            "1:00 PM",
            "winter-performance",
          ),
      ),
      SOURCE,
    );

    expect(parsed).toMatchObject({ cardCount: 2, foundCards: 2, invalidCards: 0 });
    expect(parsed.events).toEqual([
      {
        title: "The Hot Sardines",
        starts_at: "2026-10-09T20:00-04:00",
        ticket_url: "https://weinbergcenter.org/shows/the-hot-sardines/",
      },
      {
        title: "Winter performance",
        starts_at: "2026-11-07T13:00-05:00",
        ticket_url: "https://weinbergcenter.org/shows/winter-performance/",
      },
    ]);
  });

  it("preserves title word breaks across nested tags", () => {
    const html = card("Irish<br><span>Christmas</span><span>in America</span>", "Saturday December 19, 2026", "2:00 PM", "show");
    expect(parseWeinbergEventPage(page(1, html), SOURCE).events[0]?.title).toBe("Irish Christmas in America");
  });

  it("reads only the ticket control for each New Spire performance sharing a detail URL", () => {
    const html = `<article class="js-post">
      <a href="/shows/irish-christmas-in-america-2026/"><h4 class="show-title">Irish Christmas in America</h4></a>
      <div class="performance d-inline-flex">
        <div class="show-date-time"><p class="show-date">Saturday December 19, 2026</p><p class="show-time">2:00&nbsp;PM</p></div>
        <div class="show-controls-wrapper show-sold-out"><button class="btn disabled" disabled>Sold Out</button></div>
      </div>
      <div class="performance d-inline-flex">
        <div class="show-date-time"><p class="show-date">Saturday December 19, 2026</p><p class="show-time">7:30&nbsp;PM</p></div>
        <div class="show-controls-wrapper show-limited-availability"><a href="/book-online/evening">Buy Tickets</a></div>
      </div>
    </article>`;
    const result = parseWeinbergEventPage(page(1, html), SOURCE);
    const common = {
      title: "Irish Christmas in America",
      ticket_url: "https://weinbergcenter.org/shows/irish-christmas-in-america-2026/",
    };
    expect(result.events).toEqual([
      { ...common, starts_at: "2026-12-19T14:00-05:00", ticket_status: "sold_out" },
      { ...common, starts_at: "2026-12-19T19:30-05:00", ticket_status: "check_tickets" },
    ]);
  });

  it.each([
    "",
    '<div class="show-controls-wrapper show-sold-out"><button disabled>Presale sold out</button></div>',
    '<div class="show-controls-wrapper show-sold-out"><button>Sold Out</button></div>',
    '<div class="show-controls-wrapper show-sold-out"><button disabled>Sold Out</button><a>Buy Tickets</a></div>',
    '<div class="show-controls-wrapper show-good-availability"><a href="https://example.org/">Buy Tickets</a></div>',
  ])("leaves missing or ambiguous row controls unmarked (%s)", (controls) => {
    const html = card("Sold Out Last Year", "Friday October 9, 2026", "8:00 PM", "show")
      .replace("</div>", `${controls}</div>`);
    const result = parseWeinbergEventPage(page(1, html), SOURCE);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).not.toHaveProperty("ticket_status");
  });

  it("ignores a show-wide control outside the performance row", () => {
    const html = card("Show", "Friday October 9, 2026", "8:00 PM", "show")
      .replace("</article>", '<div class="show-controls-wrapper show-sold-out"><button disabled>Sold Out</button></div></article>');
    const result = parseWeinbergEventPage(page(1, html), SOURCE);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).not.toHaveProperty("ticket_status");
  });

  it("holds conflicting copies of one performance instead of taking the last status", async () => {
    const html = card("Show", "Friday October 9, 2026", "8:00 PM", "show");
    const sold = html.replace("</div>", '<div class="show-controls-wrapper show-sold-out"><button disabled>Sold Out</button></div></div>');
    const result = await fetchWeinbergEventsResult(SOURCE, {
      venueFilter: "new-spire-arts",
      fetchImpl: async (_input, init) => init?.method === "POST"
        ? response(JSON.stringify({ success: true, data: page(2, sold + html) }))
        : response(landing()),
    });
    expect(result).toMatchObject({ status: "failure", events: [], reason: "conflicting performance ticket details" });
  });

  it("reads every official page and sends the reviewed venue filter", async () => {
    const bodies: URLSearchParams[] = [];
    const fetchImpl = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      if (!init?.method) return response(landing());
      bodies.push(init.body as URLSearchParams);
      const offset = (init.body as URLSearchParams).get("postOffset");
      return response(
        JSON.stringify({
          success: true,
          data:
            offset === "0"
              ? page(
                  3,
                  card("First", "Thursday September 10, 2026", "7:30 PM", "first") +
                    card("Second", "Saturday September 19, 2026", "7:30 PM", "second"),
                )
              : page(
                  3,
                  card("Third", "Saturday October 3, 2026", "12:00 PM", "third"),
                ),
        }),
      );
    }) as typeof fetch;

    const result = await fetchWeinbergEventsResult(SOURCE, {
      venueFilter: "weinberg-center",
      fetchImpl,
    });

    expect(result.status).toBe("success");
    if (result.status !== "success") throw new Error(result.reason);
    expect(result.foundCards).toBe(3);
    expect(result.events.map((event) => event.title)).toEqual([
      "First",
      "Second",
      "Third",
    ]);
    expect(bodies.map((body) => body.get("postOffset"))).toEqual(["0", "2"]);
    expect(bodies.every((body) =>
      body.get("taxQuery") === '{"event_venues":["weinberg-center"]}'),
    ).toBe(true);
  });

  it("fails closed when pagination ends before the publisher's declared count", async () => {
    const fetchImpl = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      if (!init?.method) return response(landing());
      const offset = (init.body as URLSearchParams).get("postOffset");
      return response(
        JSON.stringify({
          success: true,
          data:
            offset === "0"
              ? page(
                  3,
                  card("First", "Thursday September 10, 2026", "7:30 PM", "first") +
                    card("Second", "Saturday September 19, 2026", "7:30 PM", "second"),
                )
              : page(3, ""),
        }),
      );
    }) as typeof fetch;

    const result = await fetchWeinbergEventsResult(SOURCE, {
      venueFilter: "weinberg-center",
      fetchImpl,
    });

    expect(result).toMatchObject({
      status: "failure",
      events: [],
      reason: "pagination ended before every event card was read",
    });
  });

  it("fails closed when an official card loses its date-time or detail link", async () => {
    const fetchImpl = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      if (!init?.method) return response(landing(1));
      return response(
        JSON.stringify({
          success: true,
          data: page(
            1,
            '<article class="js-post"><h4 class="show-title">Incomplete</h4></article>',
          ),
        }),
      );
    }) as typeof fetch;

    const result = await fetchWeinbergEventsResult(SOURCE, {
      venueFilter: "new-spire-arts",
      fetchImpl,
    });

    expect(result).toMatchObject({
      status: "failure",
      events: [],
      reason: "official event cards could not be parsed completely",
    });
  });
});

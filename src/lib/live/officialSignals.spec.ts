import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const previousStorage = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  const previous = (globalThis as unknown as Record<string, unknown>).AsyncLocalStorage;
  Object.assign(globalThis, { AsyncLocalStorage });
  return previous;
});
// Next's installed cache and fetch. A stand-in for either one cannot show
// whether Next would throw the rebuilt page away.
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external.js";
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external.js";
import { createPatchedFetcher } from "next/dist/server/lib/patch-fetch.js";

type WorkStore = NonNullable<ReturnType<typeof workAsyncStorage.getStore>>;
type WorkUnitStore = NonNullable<ReturnType<typeof workUnitAsyncStorage.getStore>>;

const FIRST_CHECK = "2026-12-21T15:00:00.000Z";
const TWENTY_MINUTES_LATER = "2026-12-21T15:20:00.000Z";
const PULSE_LIFETIME_SECONDS = 120;
const NOTICES = "Health-Notices";

const feeds = vi.fn<(url: string) => Promise<Response>>();
const answer = async () => new Response("<rss version=\"2.0\"><channel><title>Alerts</title></channel></rss>");
const requestsFor = (feed: string) => feeds.mock.calls.filter(([url]) => url.includes(feed)).length;

const entries = new Map<string, { value: unknown; storedAt: number }>();
const incrementalCache = {
  generateSimpleCacheKey: async (key: string) => key,
  get: async (key: string, { revalidate }: { revalidate: number }) => {
    const entry = entries.get(key);
    return entry && { value: entry.value, isStale: Date.now() - entry.storedAt > revalidate * 1_000 };
  },
  set: async (key: string, value: unknown) => { entries.set(key, { value, storedAt: Date.now() }); },
};

/** Read the alerts the way Next runs a stored page's rebuild, or a request to an API route. */
async function readAlerts(kind: "rebuild" | "request") {
  const { getOfficialCivicAlertsSnapshot } = await import("./officialSignals");
  const pendingRevalidates: Record<string, Promise<unknown>> = {};
  const work = { incrementalCache, route: "/pulse", pendingRevalidates } as unknown as WorkStore;
  const page = { type: "prerender-legacy", phase: "render", revalidate: PULSE_LIFETIME_SECONDS, tags: null };
  const request = { type: "request", phase: "render", url: { pathname: "/api/pulse/status", search: "" } };
  const unit = (kind === "rebuild" ? page : request) as unknown as WorkUnitStore;
  const { sourceHealth } = await workAsyncStorage.run(work, () =>
    workUnitAsyncStorage.run(unit, getOfficialCivicAlertsSnapshot));
  await Promise.all(Object.values(pendingRevalidates));
  return { sourceHealth, pageLifetime: page.revalidate };
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(FIRST_CHECK) });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  entries.clear();
  feeds.mockReset().mockImplementation(answer);
  vi.stubGlobal("fetch", createPatchedFetcher(
    ((input: string) => feeds(String(input))) as unknown as typeof fetch,
    { workAsyncStorage, workUnitAsyncStorage },
  ));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(() => {
  if (previousStorage === undefined) delete (globalThis as unknown as Record<string, unknown>).AsyncLocalStorage;
  else Object.assign(globalThis, { AsyncLocalStorage: previousStorage });
});

// December 2026 error audit: at least 70 rebuilds of Pulse and Today were thrown
// away in a week because a county feed was read again outside the shared cache.
describe("official alert feeds that were last checked 20 minutes ago", () => {
  it("does not cost Pulse its rebuild when one feed stops answering", async () => {
    await readAlerts("rebuild");
    vi.setSystemTime(TWENTY_MINUTES_LATER);
    feeds.mockClear().mockImplementation((url) =>
      url.includes(NOTICES) ? Promise.reject(new Error("timed out")) : answer());

    const { sourceHealth, pageLifetime } = await readAlerts("rebuild");

    // Next sets this to 0 when it refuses to store the page.
    expect(pageLifetime).toBe(PULSE_LIFETIME_SECONDS);
    expect(sourceHealth).toEqual([
      expect.objectContaining({ id: "city-emergency", available: true, checkedAt: TWENTY_MINUTES_LATER }),
      expect.objectContaining({ id: "health-burn-ban", available: true, checkedAt: TWENTY_MINUTES_LATER }),
      expect.objectContaining({ id: "health-closing", available: true, checkedAt: TWENTY_MINUTES_LATER }),
      expect.objectContaining({ id: "health-notice", available: false, stale: true, checkedAt: FIRST_CHECK }),
    ]);
    expect(requestsFor(NOTICES)).toBe(1);
  });

  it("gives the next request a new check from one read of each feed", async () => {
    await readAlerts("request");
    vi.setSystemTime(TWENTY_MINUTES_LATER);
    feeds.mockClear();

    const { sourceHealth } = await readAlerts("request");

    expect(sourceHealth.map(({ available, checkedAt }) => ({ available, checkedAt }))).toEqual(
      Array(4).fill({ available: true, checkedAt: TWENTY_MINUTES_LATER }),
    );
    expect(feeds).toHaveBeenCalledTimes(4);
  });

  it("tells a request the real time of the last check when a feed stops answering", async () => {
    await readAlerts("request");
    vi.setSystemTime(TWENTY_MINUTES_LATER);
    feeds.mockClear().mockRejectedValue(new Error("timed out"));

    const { sourceHealth } = await readAlerts("request");

    expect(sourceHealth.map(({ available, stale, checkedAt }) => ({ available, stale, checkedAt }))).toEqual(
      Array(4).fill({ available: false, stale: true, checkedAt: FIRST_CHECK }),
    );
    expect(feeds).toHaveBeenCalledTimes(4);
  });
});

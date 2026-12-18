// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installSavedLocks } from "../../../tests/helpers/saved-locks";
import SavedList from "./SavedList";
import { PARKING_GARAGES } from "@/data/parking-garages";
import { ARRIVAL_KEY } from "@/lib/plan/arrival";
import { PARKED_GARAGE_KEY } from "@/hooks/useParkedGarage";

// The Saved page itself, with the real device store: the event notice's
// Remove, Undo and Try again must reach the page's saved rows and its
// catalog request, not only the notice rendered on its own.
const mocks = vi.hoisted(() => ({ selected: null as string | null, toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }), fetch: vi.fn() }));
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("next/link", () => ({ default: ({ href, children, prefetch: _prefetch, ...props }: { href: string; children: React.ReactNode; prefetch?: boolean }) => { void _prefetch; return <a href={href} {...props}>{children}</a>; } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/my-radius", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/hooks/useFollows", () => ({ useFollowedSlugs: () => ({ slugs: new Set<string>(), loading: false, authed: false, truncated: false }) }));
vi.mock("@/components/pwa/KeepRadiusCard", () => ({ default: () => null }));
vi.mock("@/lib/persistence", () => ({ ensurePersistentStorage: vi.fn() }));
vi.mock("./useSavedJourney", () => ({ useSavedJourney: () => ({ journey: { sort: "town", view: "list", organizerOpen: false, selectedList: null, showPast: false, eventSlug: mocks.selected, pastEventSlug: null, placeSlug: null, scrollY: 0 }, updateJourney: vi.fn() }) }));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KEY = "fr:saved:v1";
const SAVED_AT = "2026-11-18T15:00:00.000Z";
const answer = (body: { unresolvedSlugs?: string[]; missingSlugs?: string[] }) =>
  new Response(JSON.stringify({ events: [], unresolvedSlugs: [], missingSlugs: [], ...body }), { status: 200, headers: { "Content-Type": "application/json" } });

describe("the Saved page acts on saved events the catalog cannot show", () => {
  let host: HTMLDivElement;
  let root: Root;
  let locks: ReturnType<typeof installSavedLocks>;
  beforeEach(() => {
    localStorage.clear();
    locks = installSavedLocks();
    vi.clearAllMocks();
    mocks.fetch.mockReset();
    mocks.selected = null;
    vi.stubGlobal("fetch", mocks.fetch);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    locks.restore();
    vi.unstubAllGlobals();
    localStorage.clear();
  });
  const settle = () => act(async () => { for (let i = 0; i < 4; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0)); });
  const button = (name: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((item) => item.getAttribute("aria-label") === name);
  const eventRequests = () => mocks.fetch.mock.calls.filter(([url]) => String(url) === "/api/events/by-slugs");
  const stand = () => host.querySelector(".sv-stand")?.textContent ?? "";

  it("offers retry after a saved place lookup times out on its own", async () => {
    localStorage.setItem(KEY, JSON.stringify([{ type: "place", id: "cafe-nola", saved_at: SAVED_AT }]));
    mocks.fetch.mockRejectedValueOnce(new DOMException("Timed out", "AbortError"));
    await act(async () => root.render(<SavedList />));
    await settle();
    expect(host.textContent).toContain("Try again");
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(host.textContent).not.toContain("Nothing saved yet");
  });

  it("keeps the empty state and search link beside an unreadable arrival notice", async () => {
    localStorage.setItem(ARRIVAL_KEY, "{broken");
    await act(async () => root.render(<SavedList />));
    await settle();
    expect(host.textContent).toContain("Can’t read arrival plans on this device.");
    expect(stand()).toBe("Nothing saved yet");
    expect(host.querySelector('[data-saved-empty-state] a[href="/search"]')?.textContent).toContain("Find a place or event");
    expect(localStorage.getItem(ARRIVAL_KEY)).toBe("{broken");
  });

  const reminder = (bound: boolean) => JSON.stringify({
    slug: "winter-show", title: "Winter show", start: Date.now() + 7_200_000,
    venue: bound ? { key: "W".repeat(22), name: "Weinberg Center" } : undefined,
    mode: "walk", minutes: 20, dinner: false,
  });

  it.each([true, false])("keeps a private reminder removable with a venue binding of %s", async bound => {
    localStorage.setItem(ARRIVAL_KEY, reminder(bound));
    await act(async () => root.render(<SavedList />));
    await settle();
    const section = host.querySelector('[aria-label="Arrival plan"]');
    expect(section?.textContent).toContain(bound ? "Saved venue · Weinberg Center" : "Confirm the venue");
    expect(section?.textContent).not.toContain("Leave by");
    expect(section?.querySelector("a")?.getAttribute("href")).toBe("/events/winter-show?returnTo=%2Fmy-radius#arrival");
    expect(eventRequests()).toHaveLength(0);
    const remove = section!.querySelector("button")!;
    remove.focus();
    await act(async () => remove.click());
    await settle();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(localStorage.getItem(ARRIVAL_KEY)).toBeNull();
    expect(document.activeElement).toBe(host.querySelector("#saved-page-heading"));
  });

  it("keeps the plan, alert and keyboard focus on a failed removal", async () => {
    const saved = reminder(true);
    localStorage.setItem(ARRIVAL_KEY, saved);
    await act(async () => root.render(<SavedList />));
    await settle();
    const section = host.querySelector('[aria-label="Arrival plan"]')!;
    const remove = section.querySelector("button")!;
    remove.focus();
    const original = Storage.prototype.removeItem;
    const failure = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function (this: Storage, key: string) {
      if (key === ARRIVAL_KEY) throw new Error("Storage unavailable");
      original.call(this, key);
    });
    try {
      await act(async () => remove.click());
      await settle();
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      expect(localStorage.getItem(ARRIVAL_KEY)).toBe(saved);
      expect(section.querySelector('[role="alert"]')?.textContent).toBe("Couldn’t confirm this plan on this device.");
      expect(document.activeElement).toBe(remove);
    } finally {
      failure.mockRestore();
    }
  });

  it("keeps the walk back on Saved when there are no saved events or places", async () => {
    const garage = PARKING_GARAGES[0];
    localStorage.setItem(PARKED_GARAGE_KEY, JSON.stringify({ garageId: garage.slug, expiresAt: Date.now() + 60_000 }));
    await act(async () => root.render(<SavedList />));
    await settle();
    expect(host.querySelector("[data-parked-garage]")?.textContent).toContain(garage.name);
    expect(host.textContent).toContain("Walk back");
    expect(host.textContent).not.toContain("Nothing saved yet");
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it.each([
    ["current", {}, true],
    ["stale source", { last_verified_at: "2020-12-01T12:00:00Z" }, false],
    ["unknown location", { geo_confidence: "area" }, false],
    ["cancelled", { status: "cancelled" }, false],
    ["online", { attendance_mode: "online" }, false],
  ] as const)("only walks to the selected saved show when safe (%s)", async (label, overrides, actionable) => {
    const garage = PARKING_GARAGES[0];
    const id = "downtown-recital-" + label.replaceAll(" ", "-");
    mocks.selected = id;
    const event = {
      slug: id, title: "Recital", venue_name: "Concert Hall", category: "music", municipality: "frederick",
      source: "manual", source_url: "https://example.org/recital", confidence: "curated", published_time: "range",
      geom: { lat: 39.4141261, lng: -77.4116974 }, geo_confidence: "venue_match",
      starts_at: new Date(Date.now() + 60_000).toISOString(), ends_at: new Date(Date.now() + 3_600_000).toISOString(),
      last_verified_at: new Date().toISOString(), ...overrides,
    };
    localStorage.setItem(KEY, JSON.stringify([{ type: "event", id, saved_at: SAVED_AT }]));
    localStorage.setItem(PARKED_GARAGE_KEY, JSON.stringify({ garageId: garage.slug, expiresAt: Date.now() + 60_000 }));
    mocks.fetch.mockImplementation(async () => Response.json({ events: [event], missingSlugs: [], unresolvedSlugs: [] }));
    await act(async () => root.render(<SavedList />));
    await settle();
    const parking = host.querySelector("[data-parked-garage]")!;
    expect(parking.textContent).toContain("Walk back");
    expect(parking.textContent?.includes("Walk to Concert Hall")).toBe(actionable);
    expect(eventRequests()).toHaveLength(1);
    expect(JSON.parse(eventRequests()[0][1].body)).toEqual({ slugs: [id] });
  });

  it("removes an unlisted event's saved row from the page and puts it back from Undo", async () => {
    localStorage.setItem(KEY, JSON.stringify([{ type: "event", id: "gone-event", saved_at: SAVED_AT }]));
    mocks.fetch.mockImplementation(async () => answer({ missingSlugs: ["gone-event"] }));
    await act(async () => root.render(<SavedList />));
    await settle();

    // The headline counts the event its notice says is still saved.
    expect(stand()).toBe("1 event");
    expect(host.textContent).toContain("1 saved event is no longer listed.");
    expect(host.textContent).toContain("the date you saved it (Nov 18)");
    await act(async () => button("Remove from Saved: the event that is no longer listed")!.click());
    await settle();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([]);
    expect(host.textContent).not.toContain("no longer listed");

    const [title, options] = mocks.toast.mock.calls[0];
    expect(title).toBe("Removed from Saved · 1 unlisted event");
    await act(async () => options.action.onClick());
    await settle();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([{ type: "event", id: "gone-event", saved_at: SAVED_AT }]);
    expect(host.textContent).toContain("the date you saved it (Nov 18)");
    expect(mocks.toast.error).not.toHaveBeenCalled();
  });

  it("marks a stale saved alias, distinguishes a confirmed miss and clears the warning after a refresh", async () => {
    const saved = { type: "event", id: "old-show", saved_at: SAVED_AT };
    const show = {
      slug: "renamed-show", title: "Concert", starts_at: "2099-07-08T23:00:00Z", ends_at: "2099-07-09T01:00:00Z",
      venue_name: "Concert Hall", category: "music", municipality: "frederick", source: "manual",
      ticket_url: "https://example.test/shows/concert", ticket_status: "check_tickets",
    };
    const resolved = {
      events: [show], resolvedSlugs: [{ requestedSlug: saved.id, canonicalSlug: show.slug }], unresolvedSlugs: [],
    };
    localStorage.setItem(KEY, JSON.stringify([saved]));
    mocks.fetch
      .mockImplementationOnce(async () => Response.json({ ...resolved, missingSlugs: [] }))
      .mockImplementationOnce(async () => answer({ unresolvedSlugs: [saved.id], missingSlugs: ["withdrawn-show"] }))
      .mockImplementationOnce(async () => Response.json({ ...resolved, missingSlugs: ["withdrawn-show"] }));
    await act(async () => root.render(<SavedList />));
    await settle();
    const face = () => host.querySelector("#swe-slot-renamed-show .sw-face")?.textContent;
    expect(face()).toContain("Check tickets");

    const newValue = JSON.stringify([saved, { ...saved, id: "withdrawn-show" }]);
    localStorage.setItem(KEY, newValue);
    await act(async () => { window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue })); });
    await settle();
    expect(face()).toContain("Could not refresh");
    expect(face()).not.toContain("Check tickets");
    expect(host.textContent).toContain("We could not refresh 1 saved event");
    expect(host.textContent).toContain("1 saved event is no longer listed.");

    await act(async () => button("Try again: saved events")!.click());
    await settle();
    expect(face()).toContain("Check tickets");
    expect(face()).not.toContain("Could not refresh");
    expect(host.textContent).toContain("1 saved event is no longer listed.");
  });

  it("shows the newest 100 saves and loads older ones only on request", async () => {
    const rows = Array.from({ length: 101 }, (_, i) => ({ type: "event", id: `show-${i}`, saved_at: SAVED_AT }));
    localStorage.setItem(KEY, JSON.stringify(rows));
    mocks.fetch.mockImplementation(async (_url, init) => answer({ missingSlugs: JSON.parse(String(init.body)).slugs }));
    await act(async () => root.render(<SavedList />));
    await settle();
    const requests = () => eventRequests().map(([, init]) => JSON.parse(String(init?.body)).slugs);
    expect(requests()).toEqual([rows.slice(1).map(row => row.id)]);
    expect(stand()).toContain("101 events");
    expect(button("Newer saves")?.disabled).toBe(true);
    await act(async () => button("Older saves")!.click());
    await settle();
    expect(requests()[1]).toEqual(["show-0"]);
    expect(button("Older saves")?.disabled).toBe(true);
    expect(host.textContent).toContain("1 saved event is no longer listed");
    await act(async () => button("Newer saves")!.click());
    await settle();
    expect(requests()[2]).toEqual(requests()[0]);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(rows);
  });

  it.each([["old", "current"], ["current", "old"]])(
    "shows a renamed performance only on its newer page (%s then %s)", async (older, newer) => {
      const ids = [older, ...Array.from({ length: 99 }, (_, i) => `other-${i}`), newer];
      const saves = ids.map(id => ({ type: "event", id, saved_at: SAVED_AT }));
      localStorage.setItem(KEY, JSON.stringify(saves));
      const concert = {
        slug: "current", title: "Concert", starts_at: "2099-07-08T23:00:00Z", ends_at: "2099-07-09T01:00:00Z",
        venue_name: "Concert Hall", category: "music", municipality: "frederick", source: "manual",
      };
      mocks.fetch.mockImplementation(async (_url, init) => {
        const slugs: string[] = JSON.parse(String(init.body)).slugs;
        const requestedSlug = slugs.at(-1);
        return Response.json({ events: [concert], resolvedSlugs: [{ requestedSlug, canonicalSlug: "current" }],
          missingSlugs: slugs.slice(0, -1), unresolvedSlugs: [] });
      });
      await act(async () => root.render(<SavedList />));
      await settle();
      expect(host.querySelectorAll("#swe-slot-current")).toHaveLength(1);
      await act(async () => button("Older saves")!.click());
      await settle();
      expect(host.querySelector("#swe-slot-current")).toBeNull();
      expect(host.textContent).toContain("repeat saves on a newer page");
      expect(host.textContent).not.toContain("could not load");
      expect(eventRequests()).toHaveLength(2);
      expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(saves);
    },
  );

  it("keeps a single event request when only an unrelated device save changes", async () => {
    const saved = { type: "event", id: "a-show", saved_at: SAVED_AT };
    localStorage.setItem(KEY, JSON.stringify([saved]));
    mocks.fetch.mockImplementation(async () => answer({ unresolvedSlugs: ["a-show"] }));
    await act(async () => root.render(<SavedList />));
    await settle();
    expect(eventRequests()).toHaveLength(1);
    async function update(ref: typeof saved) {
      const newValue = JSON.stringify([saved, ref]);
      localStorage.setItem(KEY, newValue);
      await act(async () => { window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue })); });
      await settle();
    }
    await update({ ...saved, type: "place", id: "a-place" });
    expect(eventRequests()).toHaveLength(1);
    await update({ ...saved, id: "another-show" });
    expect(eventRequests()).toHaveLength(2);
    expect(JSON.parse(String(eventRequests()[1][1]?.body))).toEqual({ slugs: ["a-show", "another-show"] });
  });

  it("releases the skeleton on a transport abort that did not come from navigation", async () => {
    localStorage.setItem(KEY, JSON.stringify([{ type: "event", id: "timeout-event", saved_at: SAVED_AT }]));
    mocks.fetch.mockRejectedValueOnce(new DOMException("Connection interrupted", "AbortError"));
    await act(async () => root.render(<SavedList />));
    await settle();
    expect(button("Try again: saved events")?.disabled).toBe(false);
    expect(eventRequests()).toHaveLength(1);
    expect(host.textContent).not.toContain("no longer listed");
  });

  it("asks the catalog again from Try again and lets it be pressed once the answer arrives", async () => {
    localStorage.setItem(KEY, JSON.stringify([{ type: "event", id: "slow-event", saved_at: SAVED_AT }]));
    let second!: (response: Response) => void;
    mocks.fetch
      .mockImplementationOnce(async () => answer({ unresolvedSlugs: ["slow-event"] }))
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { second = resolve; }));
    await act(async () => root.render(<SavedList />));
    await settle();

    expect(stand()).toBe("1 event");
    expect(host.textContent).toContain("We could not refresh 1 saved event right now. It is still saved.");
    expect(eventRequests()).toHaveLength(1);
    await act(async () => button("Try again: saved events")!.click());
    await settle();
    expect(eventRequests()).toHaveLength(2);
    expect(JSON.parse(String(eventRequests()[1][1]?.body))).toEqual({ slugs: ["slow-event"] });
    expect(button("Trying again: saved events")!.disabled).toBe(true);

    await act(async () => second(answer({ unresolvedSlugs: ["slow-event"] })));
    await settle();
    expect(button("Try again: saved events")!.disabled).toBe(false);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toHaveLength(1);
  });
});

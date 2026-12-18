// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setScope } from "@/lib/scope";
import TodayEventsRecovery from "./TodayEventsRecovery";

const navigation = vi.hoisted(() => ({ query: "", suspend: false }));
vi.mock("next/navigation", () => ({ useSearchParams: () => { if (navigation.suspend) throw new Promise(() => undefined); return new URLSearchParams(navigation.query); } }));
const countyEvent = { slug: "county-fixture", title: "County fixture", venue: "County hall", municipality: "frederick", time: "7:00 PM", moment: "Tonight" as const, image: null, free: true };
const brunswickEvent = { ...countyEvent, slug: "brunswick-fixture", title: "Brunswick fixture", municipality: "brunswick", venue: "Brunswick hall" };
const countyResponse = { partial: false, events: [countyEvent] };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  navigation.query = "";
  navigation.suspend = false;
  setScope("county");
});
afterEach(() => { setScope("county"); vi.unstubAllGlobals(); });

it("uses the county server brief without repeating its read", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const container = document.createElement("div"), root = createRoot(container);
  try {
    await act(async () => root.render(<TodayEventsRecovery scoped initialResponse={countyResponse} />));
    expect(container.textContent).toContain("County fixture");
    expect(fetchMock).not.toHaveBeenCalled();
  } finally { await act(async () => root.unmount()); }
});

it("replaces a county brief with the explicit town and keeps the board link in that town", async () => {
  navigation.query = "in=brunswick";
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ partial: false, events: [brunswickEvent] }) });
  vi.stubGlobal("fetch", fetchMock);
  const container = document.createElement("div"), root = createRoot(container);
  try {
    await act(async () => root.render(<TodayEventsRecovery scoped initialResponse={countyResponse} />));
    await vi.waitFor(() => expect(container.textContent).toContain("Brunswick fixture"));
    expect(container.textContent).not.toContain("County fixture");
    expect(container.textContent).toContain("Brunswick");
    expect(container.querySelector('a[href="/events?in=brunswick&returnTo=%2Ftoday%3Fin%3Dbrunswick%23whats-on&lens=today"]')).not.toBeNull();
    const url = new URL(fetchMock.mock.calls[0][0], "https://example.test");
    expect(url.searchParams.get("in")).toBe("brunswick");
    expect(url.searchParams.get("v")).toBe("agenda-2");
  } finally { await act(async () => root.unmount()); }
});

it("aborts a former town read and ignores its late response when scope changes", async () => {
  let release!: (value: unknown) => void;
  const late = new Promise(resolve => { release = resolve; });
  const fetchMock = vi.fn().mockImplementationOnce(() => late).mockResolvedValueOnce({ ok: true, json: async () => ({ partial: false, events: [brunswickEvent] }) });
  vi.stubGlobal("fetch", fetchMock);
  setScope("town:frederick");
  const container = document.createElement("div"), root = createRoot(container);
  try {
    await act(async () => root.render(<TodayEventsRecovery scoped initialResponse={countyResponse} />));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const formerSignal = fetchMock.mock.calls[0][1].signal as AbortSignal;
    await act(async () => setScope("town:brunswick"));
    await vi.waitFor(() => expect(container.textContent).toContain("Brunswick fixture"));
    expect(formerSignal.aborted).toBe(true);
    await act(async () => release({ ok: true, json: async () => countyResponse }));
    expect(container.textContent).not.toContain("County fixture");
    expect(container.querySelector('a[href="/events?in=brunswick&returnTo=%2Ftoday%3Fin%3Dbrunswick%23whats-on&lens=today"]')).not.toBeNull();
  } finally { await act(async () => root.unmount()); }
});

it("replaces the same-scope brief when a server refresh supplies a new response", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const container = document.createElement("div"), root = createRoot(container);
  try {
    await act(async () => root.render(<TodayEventsRecovery scoped initialResponse={countyResponse} />));
    expect(container.textContent).toContain("County fixture");
    await act(async () => root.render(<TodayEventsRecovery scoped initialResponse={{ partial: false, events: [brunswickEvent] }} />));
    expect(container.textContent).toContain("Brunswick fixture");
    expect(container.textContent).not.toContain("County fixture");
    expect(fetchMock).not.toHaveBeenCalled();
  } finally { await act(async () => root.unmount()); }
});

it("keeps a truthful county brief in initial HTML while the URL hook waits for hydration", () => {
  navigation.suspend = true;
  const html = renderToString(<TodayEventsRecovery scoped initialResponse={countyResponse} />);
  expect(html).toContain('href="/events/county-fixture"');
  expect(html).toContain("County fixture");
  expect(html).toContain("Whole county");
  expect(html).not.toContain("Brunswick");
});


it("retains the canonical town and exact return section in server links while the URL hook is suspended", () => {
  navigation.suspend = true;
  const html = renderToString(<TodayEventsRecovery scoped initialScope="town:brunswick" weekendFriday="2026-12-11"
    initialResponse={countyResponse} evening />);
  const doc = new DOMParser().parseFromString(html, "text/html");
  const scoped = "/events?in=brunswick&returnTo=%2Ftoday%3Fin%3Dbrunswick%23whats-on";
  expect(doc.querySelector("header a")?.getAttribute("href")).toBe(scoped);
  expect(doc.querySelector('a[aria-label="Events on Saturday, December 12, 2026"]')?.getAttribute("href"))
    .toBe(scoped + "&d=2026-12-12");
  expect(doc.body.textContent).not.toContain("County fixture");
});

it("retains matching town picks and the evening lens in the suspended server preview", () => {
  navigation.suspend = true;
  const html = renderToString(<TodayEventsRecovery scoped initialScope="town:brunswick" evening
    initialResponse={{ partial: false, events: [brunswickEvent] }} />);
  const doc = new DOMParser().parseFromString(html, "text/html");
  expect(doc.body.textContent).toContain("Brunswick fixture");
  expect(doc.querySelector("header a")?.getAttribute("href")).toBe(
    "/events?in=brunswick&returnTo=%2Ftoday%3Fin%3Dbrunswick%23whats-on&lens=today&tod=evening",
  );
});

it("rejects a wrong-town recovery without repeating the read or promising an empty calendar", async () => {
  navigation.query = "in=brunswick";
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => countyResponse });
  vi.stubGlobal("fetch", fetchMock);
  const host = document.createElement("div"), root = createRoot(host);
  try {
    await act(async () => root.render(<TodayEventsRecovery scoped initialScope="town:brunswick"
      initialResponse={{ partial: false, events: [brunswickEvent], tomorrow: countyEvent }} />));
    await vi.waitFor(() => expect(host.textContent).toContain("Event picks are unavailable here"));
    expect(host.textContent).not.toContain("County fixture");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  } finally { await act(async () => root.unmount()); }
});

it("keeps explicit whole-county selection over a remembered town and restores the Today query at its events section", async () => {
  setScope("town:brunswick");
  navigation.query = "in=county&intent=arts";
  const host = document.createElement("div"), root = createRoot(host);
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  try {
    await act(async () => root.render(<TodayEventsRecovery scoped initialResponse={countyResponse}
      weekendFriday="2026-12-11" evening />));
    const link = host.querySelector('a[aria-label="All events tonight"]')!;
    expect(link.getAttribute("href")).toBe("/events?in=county&returnTo=%2Ftoday%3Fin%3Dcounty%26intent%3Darts%23whats-on&lens=today&tod=evening");
    expect(fetchMock).not.toHaveBeenCalled();
  } finally { await act(async () => root.unmount()); }
});

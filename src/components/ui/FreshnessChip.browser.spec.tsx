// @vitest-environment jsdom
import { act } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import FreshnessChip from "./FreshnessChip";
import SourceChip from "./SourceChip";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("prints the evidence without scripts or nested links", () => {
  const html = renderToString(<a href="#event"><SourceChip label="County calendar" /> <FreshnessChip
    compact subject="Event" nowMs={Date.parse("2026-12-28T12:00:00Z")} iso="2026-12-17T20:00:00Z" /></a>);
  expect(html).toContain("County calendar");
  const unknown = renderToString(<FreshnessChip compact subject="Event" iso="2027-01-01T00:00:00Z" />);
  expect(unknown).toContain("Check time with organizer");
  expect(unknown).not.toContain("2027");
  expect(html).toContain("Dec 17, 2026");
  expect(html.match(/<a /g)).toHaveLength(1);
  expect(renderToString(<FreshnessChip compact subject="Hours" iso="bad" />)).toBe("");
});

it("never subscribes to a clock for missing or invalid hours and performance checks", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-18T20:00:00Z"));
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    for (const subject of ["Hours", "Event"] as const) {
      for (const iso of [undefined, "2026-12-18", "2026-02-30T12:00:00Z"]) {
        const row = <FreshnessChip compact subject={subject} iso={iso} fallback="Unconfirmed" />;
        expect(renderToString(row)).toBe("Unconfirmed");
        await act(async () => root.render(row));
        expect(host.textContent).toBe("Unconfirmed");
        expect(vi.getTimerCount()).toBe(0);
      }
      await act(async () => root.render(<FreshnessChip compact subject={subject} iso="2026-12-18T19:00:00Z" />));
      expect(vi.getTimerCount()).toBe(1);
    }
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
  }
});

it("hydrates with an advancing clock and updates an already mounted chip on the next render", async () => {
  const iso = "2026-11-24T12:00:00Z";
  let clock = Date.parse("2026-11-24T15:00:00Z");
  const now = vi.spyOn(Date, "now").mockImplementation(() => clock++);
  const container = document.createElement("div");
  let root: Root | undefined;
  try {
    const chip = <FreshnessChip iso={iso} />;
    container.innerHTML = renderToString(chip);
    expect(container.innerHTML).toBe("");
    const onRecoverableError = vi.fn();
    await act(async () => { root = hydrateRoot(container, chip, { onRecoverableError }); });
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(container.textContent).toBe("Listing checked at source · 3h ago");

    clock = Date.parse("2026-12-01T12:00:00Z");
    await act(async () => { root!.render(<FreshnessChip iso={iso} className="in-sheet" />); });
    expect(container.textContent).toBe("Listing checked at source · 7d ago");

    await act(async () => { root!.render(<FreshnessChip iso="2026-12-01T11:00:00Z" subject="Hours" />); });
    expect(container.textContent).toBe("Hours checked at source · 1h ago");

    // A 36-hour-old check is usable for a later show until the near-term cutoff.
    await act(async () => { root!.render(<FreshnessChip subject="Event" iso="2026-11-30T00:00:00Z"
      eventStartsAt="2026-12-03T12:01:00Z" />); });
    expect(container.textContent).toContain("Event checked at source");
    clock += 61_000;
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(container.textContent).toContain("Event last checked");
  } finally {
    now.mockRestore();
    if (root) await act(async () => root!.unmount());
  }
});

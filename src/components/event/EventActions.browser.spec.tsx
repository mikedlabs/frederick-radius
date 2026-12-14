// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EventActions from "./EventActions";

vi.mock("@/lib/haptics", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/track", () => ({ track: vi.fn() }));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const performance = {
  slug: "winter-show-730", title: "Winter show", venue_name: "New Spire Arts",
  starts_at: "2026-12-20T00:30Z", ends_at: "2026-12-20T02:30Z", ticket_status: "sold_out" as const,
};
const url = window.location.origin + "/events/" + performance.slug;
const text = "Winter show · Sat, Dec 19, 2026 · 7:30 PM ET · New Spire Arts · Sold out";

describe("Sharing a single performance", () => {
  let host: HTMLDivElement;
  let root: Root;
  const share = vi.fn(), writeText = vi.fn(), canShare = vi.fn();
  const button = () => host.querySelector("button")!;
  beforeEach(() => {
    share.mockReset();
    writeText.mockReset();
    canShare.mockReset();
    vi.stubGlobal("fetch", vi.fn());
    vi.stubGlobal("navigator", { share, canShare, clipboard: { writeText } });
    history.replaceState({}, "", "/events?returnTo=private&in=brunswick#events-map");
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  async function render(labeled = false) {
    await act(async () => root.render(<EventActions event={performance} labeled={labeled} actions={["share"]} />));
  }

  it.each([false, true])("opens the share sheet synchronously with the exact time and public link (labeled %s)", async labeled => {
    await render(labeled);
    await act(async () => {
      button().click();
      expect(share).toHaveBeenCalledWith({ title: performance.title, text, url });
      button().click();
    });
    expect(share).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
    expect(canShare).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
    const download = host.querySelector<HTMLAnchorElement>("a[download]");
    if (labeled) expect(download).toBeNull();
    else {
      expect(download?.download).toBe("winter-show-730.png");
      expect(download?.getAttribute("href")).toBe("/api/og?type=event&slug=winter-show-730&format=story");
    }
  });

  it("leaves cancellation alone and accepts the next deliberate tap", async () => {
    share.mockRejectedValueOnce(new DOMException("Canceled", "AbortError"));
    await render();
    await act(async () => button().click());
    expect(writeText).not.toHaveBeenCalled();
    expect(host.querySelector("input, [role=status]")).toBeNull();
    await act(async () => button().click());
    expect(share).toHaveBeenCalledTimes(2);
  });

  it("falls back to copying details on a real failure, then clears the confirmation", async () => {
    vi.useFakeTimers();
    share.mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"));
    await render(true);
    await act(async () => button().click());
    expect(writeText).toHaveBeenCalledWith(text + "\n" + url);
    expect(button().textContent).toBe("Details copied");
    await act(async () => vi.advanceTimersByTimeAsync(1600));
    expect(button().textContent).toBe("Share");
  });

  it("offers the selectable public link when Web Share and clipboard are both unavailable", async () => {
    vi.stubGlobal("navigator", {});
    await render();
    await act(async () => button().click());
    const input = host.querySelector("input")!;
    expect(input.readOnly).toBe(true);
    expect(input.value).toBe(url);
    expect(host.querySelector("[role=status]")?.textContent).toBe("Copy this link");
    input.focus();
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(url.length);
    expect(fetch).not.toHaveBeenCalled();
  });
});

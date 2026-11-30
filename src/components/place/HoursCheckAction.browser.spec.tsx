// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HoursCheckAction from "./HoursCheckAction";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("HoursCheckAction", () => {
  let host: HTMLDivElement;
  let root: Root;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    window.history.replaceState({}, "", "/places/thai-table-frederick");
    fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }));
    vi.stubGlobal("fetch", fetchMock);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it("renders a verified dated label and records a 1-tap Yes confirmation", async () => {
    await act(async () => {
      root.render(
        <HoursCheckAction
          placeSlug="thai-table-frederick"
          placeName="Thai Table"
          verificationLabel="Verified Nov 29, 2026 via Thai Table"
          verified
        />,
      );
    });

    const stamp = host.querySelector("[data-hours-verification-label]");
    expect(stamp?.textContent).toBe("Verified Nov 29, 2026 via Thai Table");
    expect(stamp?.getAttribute("data-hours-verified")).toBe("true");

    const yesButton = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Confirm hours are still right for Thai Table"]',
    );
    expect(yesButton).not.toBeNull();

    await act(async () => {
      yesButton!.click();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/feedback");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      source: "hours-check",
      reason: "still_right",
      resultRef: "/places/thai-table-frederick",
      pathname: "/places/thai-table-frederick",
    });
    expect(host.querySelector("[data-hours-check-receipt]")?.textContent).toBe(
      "Confirmed. Recorded for review.",
    );
  });

  it("renders Unverified, call ahead and lets visitors flag a change with an optional note", async () => {
    await act(async () => {
      root.render(
        <HoursCheckAction
          placeSlug="chocosombra-frederick"
          placeName="ChocoSombra"
          verificationLabel="Unverified, call ahead"
          verified={false}
        />,
      );
    });

    const stamp = host.querySelector("[data-hours-verification-label]");
    expect(stamp?.textContent).toBe("Unverified, call ahead");
    expect(stamp?.getAttribute("data-hours-verified")).toBe("false");

    const flagButton = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Flag changed hours for ChocoSombra"]',
    );
    expect(flagButton?.getAttribute("aria-expanded")).toBe("false");

    await act(async () => {
      flagButton!.click();
    });
    expect(flagButton?.getAttribute("aria-expanded")).toBe("true");

    const input = host.querySelector<HTMLInputElement>("input[type='text']");
    expect(input).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "Closes at 6pm on Sundays now");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const form = host.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      source: "hours-check",
      reason: "hours_changed",
      resultRef: "/places/chocosombra-frederick",
      pathname: "/places/thai-table-frederick",
      note: "Closes at 6pm on Sundays now",
    });
    expect(host.querySelector("[data-hours-check-receipt]")?.textContent).toBe(
      "Flag sent for review.",
    );
  });

  it("never fakes a receipt when durable feedback storage returns 503", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503 });

    await act(async () => {
      root.render(
        <HoursCheckAction
          placeSlug="thai-table-frederick"
          placeName="Thai Table"
          verificationLabel="Verified Nov 29, 2026 via Thai Table"
          verified
        />,
      );
    });

    const yesButton = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Confirm hours are still right for Thai Table"]',
    );
    await act(async () => {
      yesButton!.click();
    });

    expect(host.querySelector("[data-hours-check-receipt]")).toBeNull();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Couldn’t save that check");
  });
});

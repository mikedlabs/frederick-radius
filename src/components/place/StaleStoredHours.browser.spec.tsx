// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import StaleStoredHours from "./StaleStoredHours";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("StaleStoredHours", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  it("displays the clear stale notice, full weekday schedule, and confirmation links without open-now claims", async () => {
    await act(async () => {
      root.render(
        <StaleStoredHours
          checkedLabel="Aug 2026"
          weekdayLines={[
            "Monday: 11:00 AM - 9:00 PM",
            "Tuesday: 11:00 AM - 9:00 PM",
            "Wednesday: 11:00 AM - 9:00 PM",
            "Thursday: 11:00 AM - 9:00 PM",
            "Friday: 11:00 AM - 10:00 PM",
            "Saturday: 11:00 AM - 10:00 PM",
            "Sunday: 11:00 AM - 9:00 PM",
          ]}
          phone="(301) 555-0100"
          website="https://example.com"
        />,
      );
    });

    const container = host.querySelector("[data-stale-stored-hours]");
    expect(container).not.toBeNull();
    expect(container?.getAttribute("data-stale-checked-label")).toBe("Aug 2026");

    const notice = host.querySelector("[data-stale-hours-notice]");
    expect(notice?.textContent).toBe("Hours last checked Aug 2026, may have changed.");

    const rows = host.querySelectorAll("ul[aria-label='Stored weekly hours'] li");
    expect(rows.length).toBe(7);
    expect(host.textContent).toContain("11:00 AM - 9:00 PM");
    expect(host.textContent).not.toMatch(/Open now|Open until|Closing soon/i);
    expect(host.textContent).not.toMatch(/\u2014/);

    const callLink = host.querySelector<HTMLAnchorElement>('a[data-decision-action="call"]');
    expect(callLink?.getAttribute("href")).toBe("tel:(301) 555-0100");
    expect(callLink?.textContent).toContain("Call to confirm");

    const siteLink = host.querySelector<HTMLAnchorElement>('a[data-decision-action="website"]');
    expect(siteLink?.getAttribute("href")).toBe("https://example.com");
    expect(siteLink?.textContent).toContain("Check official website");
  });
});

// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { haptic } from "@/lib/haptics";
import { Button, buttonClassName } from "./Button";
import { Chip } from "./Chip";
import Pill from "./Pill";
import FilterChip from "./FilterChip";
import SourceChip from "./SourceChip";
import TrustChip from "./TrustChip";
import ReasonChip from "./ReasonChip";
import ShareButton from "@/components/place/ShareButton";

vi.mock("@/lib/haptics", () => ({ haptic: vi.fn() }));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("Action and information hierarchy", () => {
  it("retains a text size and a separate readable color in every action", () => {
    for (const variant of ["primary", "secondary", "quiet"] as const) {
      const cls = buttonClassName(variant, "sm", "text-body").split(" ");
      expect(cls).toContain("min-h-11");
      expect(cls).toContain("text-body");
      expect(cls).not.toContain("text-meta");
      expect(cls.some(token => token.startsWith("text-[var(--app-"))).toBe(true);
    }
    const link = renderToStaticMarkup(
      <Button href="/events" prefetch={false} data-decision-action="calendar">See events</Button>,
    );
    expect(link).toContain('href="/events"');
    expect(link).toContain('data-decision-action="calendar"');
    expect(link).toContain("data-press-face");
    const share = renderToStaticMarkup(<ShareButton title="Market Street" url="/places/market" />);
    expect(share).toContain('aria-label="Share Market Street"');
    expect(share).toContain('type="button"');
    expect(share).toContain("min-h-11");
  });

  it("never makes a source or status look or act like a control", () => {
    const markup = renderToStaticMarkup(<>
      <Chip tabular>6 min</Chip>
      <SourceChip label="County calendar" />
      <SourceChip label="  " />
      <TrustChip detail signal={{ level: "verified", label: "Official source", basis: "City calendar." }} />
      <ReasonChip tone="near" label="Near Carroll Creek" />
    </>);
    const template = document.createElement("template");
    template.innerHTML = markup;
    const labels = template.content.querySelectorAll<HTMLElement>("[data-chip]");
    expect(labels).toHaveLength(4);
    expect(template.content.querySelectorAll("[data-source-chip]")).toHaveLength(2);
    expect(template.content.querySelector("[data-trust-label]")?.textContent).toBe("Official source");
    expect(template.content.querySelector("[data-reason-tone=near]")?.textContent).toBe("Near Carroll Creek");
    expect(template.content.querySelector("button, a, [tabindex]")).toBeNull();
    for (const label of labels) {
      expect(label.className).not.toMatch(/rounded|border|shadow|bg-/);
      expect(label.className).toContain("text-meta");
      expect(label.style.background).toBe("");
    }
  });

  it("retains native dock focus, selected state, and a single haptic owner", async () => {
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    const pick = vi.fn(() => haptic("light"));
    const view = (active: boolean) => <>
      <Pill dock active={active} data-events-preset="tonight" data-on={active || undefined}
        aria-label="Tonight" onClick={pick}>Tonight</Pill>
      <FilterChip label="Coffee" count={3} onClick={vi.fn()} />
    </>;
    try {
      await act(async () => root.render(view(false)));
      const [dock, filter] = host.querySelectorAll("button");
      dock.focus();
      dock.click();
      await act(async () => root.render(view(true)));
      expect(document.activeElement).toBe(dock);
      expect(dock.type).toBe("button");
      expect(dock.style.minHeight).toBe("44px");
      expect(dock.getAttribute("aria-pressed")).toBe("true");
      expect(dock.dataset.eventsPreset).toBe("tonight");
      expect(dock.dataset.on).toBe("true");
      expect(pick).toHaveBeenCalledTimes(1);
      expect(haptic).toHaveBeenCalledTimes(1);
      filter.click();
      expect(haptic).toHaveBeenCalledTimes(2);
      expect(filter.textContent).toContain("3");
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});

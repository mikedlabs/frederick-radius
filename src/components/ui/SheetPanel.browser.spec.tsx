// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import Sheet from "./Sheet";

vi.mock("next/navigation", () => ({ usePathname: () => window.location.pathname }));
vi.mock("@/lib/haptics", () => ({ haptic: vi.fn() }));

it("gives Motion the actual shared panel and locks only the page behind its scrolling body", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const { style } = document.documentElement;
  const previous = style.overflowY;
  try {
    await act(async () => root.render(
      <Sheet open title="Search area" subtitle="Choose a town" onClose={vi.fn()}
        maxHeight="70dvh" footer={<button type="button">Use area</button>}>
        <button type="button">Brunswick</button>
      </Sheet>,
    ));
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Search area"]')!;
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.querySelectorAll("[data-bottom-sheet-panel]")).toHaveLength(1);
    const panel = dialog.querySelector<HTMLElement>("[data-bottom-sheet-panel]")!;
    expect(document.activeElement).toBe(panel);
    expect(panel.style.maxHeight).toBe("70dvh");
    expect(panel.style.background).toBe("var(--app-bg-elevated-solid)");
    expect(panel.classList.contains("sm:max-w-[760px]")).toBe(true);
    expect(panel.querySelector("[data-sheet-handle] button")?.getAttribute("aria-label")).toBe("Close Search area");
    expect(panel.querySelector("header h2")?.textContent).toBe("Search area");
    expect(panel.querySelectorAll("[data-sheet-body]")).toHaveLength(1);
    expect(panel.querySelector("[data-sheet-body]")?.textContent).toBe("Brunswick");
    expect(panel.querySelector("[data-sheet-body] + footer")?.textContent).toBe("Use area");
    expect(style.overflowY).toBe("hidden");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
  expect(style.overflowY).toBe(previous);
});

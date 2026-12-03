// @vitest-environment jsdom
import { act } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import FreshnessChip from "./FreshnessChip";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
  } finally {
    now.mockRestore();
    if (root) await act(async () => root!.unmount());
  }
});

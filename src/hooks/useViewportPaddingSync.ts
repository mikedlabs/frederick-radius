"use client";

import { useEffect } from "react";
import type { MapAdapter, ViewportPadding } from "@/lib/spatial/MapAdapter";

export type SheetSnapPoint = "peek" | "half" | "expanded";

export const DESKTOP_COMMAND_DECK_WIDTH = 420;

export function computeSpatialPadding({
  isDesktop,
  snap,
  viewportHeight,
  measuredSheetPx,
}: {
  isDesktop: boolean;
  snap: SheetSnapPoint;
  viewportHeight: number;
  measuredSheetPx?: number;
}): ViewportPadding {
  if (isDesktop) {
    return {
      top: 24,
      right: 24,
      bottom: 28,
      left: DESKTOP_COMMAND_DECK_WIDTH + 24,
    };
  }
  const safeHeight = Math.max(480, viewportHeight || 844);
  const fallbackSheetPx =
    snap === "peek"
      ? 148
      : snap === "half"
        ? Math.round(safeHeight * 0.46)
        : Math.round(safeHeight * 0.72);
  const sheetHeight = Math.min(
    Math.round(safeHeight * 0.76),
    Math.max(120, measuredSheetPx ?? fallbackSheetPx),
  );
  return {
    top: 68,
    right: 16,
    bottom: sheetHeight + 16,
    left: 16,
  };
}

/**
 * Synchronizes the active mobile sheet snap height (`peek` / `half` / `expanded`)
 * or desktop 420px Command Deck width directly into `MapAdapter.setViewportPadding`
 * and publishes CSS custom properties for floating controls.
 */
export function useViewportPaddingSync({
  adapter,
  snap,
  measuredSheetPx,
  enabled = true,
}: {
  adapter: MapAdapter | null;
  snap: SheetSnapPoint;
  measuredSheetPx?: number;
  enabled?: boolean;
}): void {
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    const sync = () => {
      const isDesktop = window.innerWidth >= 1024;
      const padding = computeSpatialPadding({
        isDesktop,
        snap,
        viewportHeight: window.innerHeight,
        measuredSheetPx,
      });
      adapter?.setViewportPadding(padding, true);
      document.documentElement.style.setProperty("--spatial-pad-bottom", `${padding.bottom}px`);
      document.documentElement.style.setProperty("--spatial-pad-left", `${padding.left}px`);
    };

    sync();
    window.addEventListener("resize", sync, { passive: true });
    return () => {
      window.removeEventListener("resize", sync);
    };
  }, [adapter, enabled, measuredSheetPx, snap]);
}

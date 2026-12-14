"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { SheetSnapPoint } from "@/hooks/useViewportPaddingSync";
import { haptic } from "@/lib/haptics";

interface SpatialBottomSheetProps {
  snap: SheetSnapPoint;
  onSnapChange: (next: SheetSnapPoint) => void;
  onMeasuredHeight?: (px: number) => void;
  headerSummary: ReactNode;
  children: ReactNode;
}

const SNAP_ORDER: ReadonlyArray<SheetSnapPoint> = ["peek", "half", "expanded"];

function targetHeightRatio(snap: SheetSnapPoint): number {
  if (snap === "peek") return 0.19;
  if (snap === "half") return 0.46;
  return 0.74;
}

/**
 * Gesture-isolated 3-Snap Physics Sheet (`peek` / `half` / `expanded`) for mobile `< lg`.
 * - Handle captures vertical drag gestures (`touch-action: none`) without panning WebGL canvas.
 * - Body scroll container isolates `overscroll-behavior: contain` with zero iOS rubber-banding.
 */
export default function SpatialBottomSheet({
  snap,
  onSnapChange,
  onMeasuredHeight,
  headerSummary,
  children,
}: SpatialBottomSheetProps) {
  const sheetRef = useRef<HTMLElement>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startY: number;
    startHeightPx: number;
  } | null>(null);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const reportHeight = useCallback(() => {
    const el = sheetRef.current;
    if (!el || !onMeasuredHeight) return;
    const rect = el.getBoundingClientRect();
    if (rect.height > 0) {
      onMeasuredHeight(Math.round(rect.height));
    }
  }, [onMeasuredHeight]);

  useEffect(() => {
    reportHeight();
    const el = sheetRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => reportHeight());
    observer.observe(el);
    return () => observer.disconnect();
  }, [reportHeight, snap]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const el = sheetRef.current;
    if (!el) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startHeightPx: el.getBoundingClientRect().height,
    };
    setIsDragging(true);
    setDragOffsetPx(0);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const deltaY = state.startY - e.clientY; // positive = dragged upward
    setDragOffsetPx(Math.max(-260, Math.min(340, deltaY)));
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    e.stopPropagation();
    dragStateRef.current = null;
    setIsDragging(false);

    const deltaY = state.startY - e.clientY;
    setDragOffsetPx(0);

    const currentIdx = SNAP_ORDER.indexOf(snap);
    if (deltaY > 48 && currentIdx < SNAP_ORDER.length - 1) {
      haptic("light");
      onSnapChange(SNAP_ORDER[currentIdx + 1]!);
    } else if (deltaY < -48 && currentIdx > 0) {
      haptic("light");
      onSnapChange(SNAP_ORDER[currentIdx - 1]!);
    }
  };

  const heightCss =
    snap === "peek"
      ? "92px"
      : `${Math.round(targetHeightRatio(snap) * 100)}dvh`;

  return (
    <section
      ref={sheetRef}
      aria-label="Spatial discovery sheet"
      data-spatial-bottom-sheet
      data-sheet-snap={snap}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute inset-x-0 bottom-0 flex max-w-full flex-col overflow-x-hidden rounded-t-[var(--app-radius-xl)] border-t lg:hidden"
      style={{
        zIndex: "var(--z-map-drawer)",
        height: `calc(${heightCss} + ${dragOffsetPx}px)`,
        // The map pane excludes both navigation bars. Leave space for
        // the town picker and its touch targets even on a short viewport.
        maxHeight: "min(82dvh, calc(100% - 74px))",
        minHeight: "88px",
        borderColor: "var(--app-border)",
        background: "var(--app-bg-elevated-solid)",
        boxShadow: "var(--app-elev-4)",
        transition: isDragging
          ? "none"
          : "height 260ms cubic-bezier(0.22, 1, 0.36, 1)",
      }}
    >
      {/* Drag Handle + Deterministic 3-Snap Tactile Stepper */}
      <div
        data-sheet-drag-handle
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        className="shrink-0 cursor-grab select-none border-b px-[12px] py-[8px] active:cursor-grabbing"
        style={{
          touchAction: "none",
          borderColor: "var(--app-border)",
        }}
      >
        <div className="mx-auto mb-[8px] h-[4px] w-[40px] rounded-full" style={{ background: "var(--app-control-border)" }} />
        <div className="flex items-center justify-between gap-[8px]">
          <div className="min-w-0 flex-1">{headerSummary}</div>
          <div
            role="group"
            aria-label="Sheet height"
            className="flex shrink-0 items-center gap-[4px]"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {(
              [
                ["peek", "Peek"],
                ["half", "Half"],
                ["expanded", "Full"],
              ] as const
            ).map(([key, label]) => {
              const active = snap === key;
              return (
                <button
                  key={key}
                  type="button"
                  data-sheet-snap-btn={key}
                  aria-pressed={active}
                  onClick={() => {
                    haptic("light");
                    onSnapChange(key);
                  }}
                  className="tap-44 tactile-press telemetry-mono inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--app-radius-sm)] border px-[6px] text-[max(11px,0.625rem)] font-bold"
                  style={{
                    borderColor: active ? "var(--app-signal)" : "var(--app-border)",
                    background: active ? "var(--app-ink)" : "var(--app-surface-interactive)",
                    color: active ? "var(--app-bg)" : "var(--app-ink-2)",
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Isolated Internal Scroll Body (hidden in Peek so map stays wide open and uncluttered) */}
      {snap !== "peek" && (
        <div
          data-sheet-scroll-body
          className="min-h-0 flex-1 px-[12px] py-[10px]"
          style={{
            overflowY: "auto",
            overscrollBehavior: "contain",
            touchAction: "pan-y",
            WebkitOverflowScrolling: "touch",
          }}
        >
          {children}
        </div>
      )}
    </section>
  );
}

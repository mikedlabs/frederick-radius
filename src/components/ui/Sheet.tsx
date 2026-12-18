"use client";

import type { ReactNode, RefObject } from "react";
import BottomSheet, { SheetHandle } from "@/components/ui/BottomSheet";
import { SheetContent } from "./SheetPanel";

/**
 * Compatibility wrapper for the app's canonical progressive-detail surface.
 *
 * Ask and Feedback historically carried a second hand-built sheet with
 * different motion, focus, swipe, and touch-target behavior. Keeping this
 * small adapter preserves their simple API while BottomSheet owns the actual
 * dialog contract everywhere: focus trap and return, reduced motion, Escape,
 * backdrop and drag dismissal, route cleanup, safe areas, and page scroll.
 */
export default function Sheet({
  open,
  onClose,
  title,
  subtitle,
  footer,
  children,
  maxHeight = "85dvh",
  historyLayerId,
  returnFocusRef,
  focusReturnHref,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  footer?: ReactNode;
  children: ReactNode;
  /** Tallest the panel can grow. */
  maxHeight?: string;
  /** Optional native Back-button layer for route-owned temporary surfaces. */
  historyLayerId?: string;
  /** Explicit launcher for pointer openings that do not move browser focus. */
  returnFocusRef?: RefObject<HTMLElement | null>;
  /** Exact same-path location restored by a caller-owned close controller. */
  focusReturnHref?: string;
}) {
  const label = title?.trim() || "Details";

  return (
    <BottomSheet
      present={open}
      onClose={onClose}
      ariaLabel={label}
      historyLayerId={historyLayerId}
      returnFocusRef={returnFocusRef}
      focusReturnHref={focusReturnHref}
      maxHeight={maxHeight}
    >
      {(dismiss) => (
        <>
          <SheetHandle onClose={dismiss} closeLabel={`Close ${label}`} />
          <SheetContent title={title} subtitle={subtitle} footer={footer}>
            {children}
          </SheetContent>
        </>
      )}
    </BottomSheet>
  );
}

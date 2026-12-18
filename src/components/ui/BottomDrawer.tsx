"use client";

import { Drawer } from "vaul";
import {
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useRef,
} from "react";
import { X } from "lucide-react";
import {
  releaseAbandonedHistoryLayer,
  useReversibleHistoryLayer,
} from "@/hooks/useReversibleHistoryLayer";
import { haptic } from "@/lib/haptics";
import { SheetContent, SheetGrip, SheetPanel, type SheetAppearance } from "./SheetPanel";

/**
 * BottomDrawer — brand-aligned wrapper around the Vaul drawer
 * primitive. Per master UI brief §6 + §10 + §16: bottom sheets are
 * the native-feeling mobile pattern for filters, place previews,
 * amenities, and any deep-but-temporary view. Vaul handles the
 * drag-to-snap physics, focus trap, body-scroll lock, and ESC
 * handler — wrapping it here keeps brand styling DRY, and supplies the
 * app rules the library cannot know: Back closes the drawer in place
 * (`historyLayerId`), and a toast raised above it stays usable.
 *
 * Toasts: a press on a Sonner toast does not count as a press outside the
 * drawer, so its action runs and the drawer stays open. Known limit: Radix's
 * focus trap pulls Sonner's Alt+T shortcut back into the drawer, so a
 * keyboard cannot reach a toast while a drawer is open. Feedback that starts
 * inside a drawer should use an in-drawer status (BeerSheet's "Saved" label
 * is the model) and keep toasts for outcomes that outlive it.
 *
 * Usage:
 *   <BottomDrawer
 *     trigger={<button>Open filters</button>}
 *     title="Filters"
 *     subtitle="Filter what's showing"
 *   >
 *     {/* drawer content *\/}
 *   </BottomDrawer>
 *
 * Or controlled, when the trigger is somewhere else:
 *   <BottomDrawer open={isOpen} onOpenChange={setIsOpen} title="…">
 *     …
 *   </BottomDrawer>
 */
export type BottomDrawerProps = {
  /** Drawer content. */
  children: ReactNode;
  /** Optional in-place trigger button. Omit for controlled mode. */
  trigger?: ReactNode;
  /** Shown in the drawer header for context + screen readers. */
  title: string;
  /** Optional one-line subhead under the title. */
  subtitle?: string;
  /** Controlled open state. */
  open?: boolean;
  /** Open-state callback for controlled mode. */
  onOpenChange?: (open: boolean) => void;
  /** A completed action can return focus to its new result instead of its opener. */
  getReturnFocusTarget?: () => HTMLElement | null;
  /** Hide the visible title/subtitle header (kept for screen readers)
   *  so content can render flush under the drag handle — e.g. a
   *  full-bleed photo cover. Default false. */
  bareHeader?: boolean;
  /** Delegate Escape within an explicitly owned inline panel, if supplied. */
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  /** Opaque by default, so the page beneath never reads through the
   *  controls. "translucent" is an explicit opt-in for a light surface. */
  surface?: SheetAppearance["surface"];
  /** "standard" caps the drawer at 760px and centers it from the `sm`
   *  breakpoint, matching BottomSheet. "wide" keeps the full width for
   *  content that was laid out for it. */
  width?: SheetAppearance["width"];
  /** Give a controlled drawer the app's Back rule: opening pushes one
   *  same-URL history entry, Back closes the drawer in place, every other
   *  close removes that entry, and an in-app link inside it replaces the
   *  entry instead of stranding it. Keep the id stable while the drawer is
   *  open. Omit it when the caller already owns a history entry for this
   *  drawer (a route or a query parameter). A caller that changes the URL as
   *  it closes the drawer must let the entry leave first, with
   *  `navigateAfterHistoryLayer(id, next)`. */
  historyLayerId?: string;
};

export default function BottomDrawer({
  children,
  trigger,
  title,
  subtitle,
  open,
  onOpenChange,
  getReturnFocusTarget,
  bareHeader = false,
  onEscapeKeyDown,
  surface = "solid",
  width = "standard",
  historyLayerId,
}: BottomDrawerProps) {
  const ownsHistoryLayer = Boolean(historyLayerId) && open !== undefined;

  // Most controlled drawers are opened by a button outside Drawer.Root, so
  // Radix has no registered trigger to restore. Remember that real opener
  // before Vaul moves focus into the modal.
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const restoreFrameRef = useRef<number | null>(null);
  const restoreTimerRef = useRef<number | null>(null);
  const drawerOpenRef = useRef(Boolean(open));
  const previousControlledOpenRef = useRef(false);
  const historyLayer = useReversibleHistoryLayer({
    active: ownsHistoryLayer && Boolean(open),
    id: historyLayerId ?? "",
    // Back asks the parent to close. A drawer that has already closed has
    // nothing left to report.
    onDismiss: () => {
      if (drawerOpenRef.current) onOpenChange?.(false);
    },
  });

  const rememberCurrentFocus = useCallback(() => {
    const activeElement = document.activeElement;
    returnFocusRef.current =
      activeElement instanceof HTMLElement && activeElement !== document.body
        ? activeElement
        : null;
  }, []);

  const restoreRememberedFocus = useCallback(() => {
    if (restoreFrameRef.current !== null) {
      window.cancelAnimationFrame(restoreFrameRef.current);
    }
    if (restoreTimerRef.current !== null) {
      window.clearTimeout(restoreTimerRef.current);
      restoreTimerRef.current = null;
    }
    const restoreWhenSafe = () => {
      restoreFrameRef.current = null;
      if (drawerOpenRef.current) return;
      const returnTarget = getReturnFocusTarget?.() ?? returnFocusRef.current;
      if (!returnTarget?.isConnected) return;
      const focusIsSafe = () => {
        const activeModals = document.querySelectorAll(
          '[role="dialog"][aria-modal="true"]:not([aria-hidden="true"]):not([data-state="closed"])',
        );
        return Array.from(activeModals).every((modal) => modal.contains(returnTarget));
      };
      if (returnTarget.closest('[aria-hidden="true"]')) {
        // Vaul keeps the background hidden during its 500ms exit animation.
        // This fallback also covers test environments where animation-end never
        // fires; onCloseAutoFocus replaces it as soon as the real exit finishes.
        restoreTimerRef.current = window.setTimeout(() => {
          restoreTimerRef.current = null;
          if (
            !drawerOpenRef.current
            && returnTarget.isConnected
            && focusIsSafe()
          ) {
            returnTarget.focus({ preventScroll: true });
          }
        }, 550);
        return;
      }
      if (returnTarget.isConnected && focusIsSafe()) {
        returnTarget.focus({ preventScroll: true });
      }
    };
    restoreFrameRef.current = window.requestAnimationFrame(restoreWhenSafe);
  }, [getReturnFocusTarget]);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) rememberCurrentFocus();
      // In controlled mode, the prop is the source of truth. A parent may
      // delay or reject a close request, so do not mark the drawer closed or
      // restore focus until the controlled `open` value actually changes.
      if (open === undefined) drawerOpenRef.current = nextOpen;
      onOpenChange?.(nextOpen);
      haptic("light");
      if (!nextOpen && open === undefined) restoreRememberedFocus();
    },
    [onOpenChange, open, rememberCurrentFocus, restoreRememberedFocus],
  );

  useLayoutEffect(() => {
    if (open === undefined) return;

    const wasOpen = previousControlledOpenRef.current;
    if (open && !wasOpen) rememberCurrentFocus();
    drawerOpenRef.current = open;
    previousControlledOpenRef.current = open;
    if (!open && wasOpen) {
      // One place removes the drawer's history entry, whichever way it closed:
      // Close, Escape, the overlay, a drag, or the parent's own control such
      // as "Show 12 beers". After Back the entry is already gone and this
      // does nothing, so Back never lands on a dead same-URL stop.
      if (ownsHistoryLayer) historyLayer.dismiss();
      restoreRememberedFocus();
    }
  }, [historyLayer, open, ownsHistoryLayer, rememberCurrentFocus, restoreRememberedFocus]);

  // The entry this drawer pushed, while it is open. A drawer whose slot is
  // replaced unmounts without receiving open=false, so the close above never
  // runs. The unmount below removes that entry, and only when nothing else has
  // moved history in the same turn, so a real navigation is never reversed.
  const openLayerRef = useRef<{ id: string; href: string } | null>(null);
  const mountedRef = useRef(false);
  useLayoutEffect(() => {
    if (!ownsHistoryLayer || !open || !historyLayerId) {
      openLayerRef.current = null;
    } else if (openLayerRef.current?.id !== historyLayerId) {
      openLayerRef.current = { id: historyLayerId, href: window.location.href };
    }
  }, [historyLayerId, open, ownsHistoryLayer]);
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const layer = openLayerRef.current;
      if (!layer) return;
      // Strict Mode remounts before this runs, and a route commit has already
      // written its own entry by then.
      queueMicrotask(() => {
        if (!mountedRef.current) releaseAbandonedHistoryLayer(layer.id, layer.href);
      });
    };
  }, []);

  useLayoutEffect(
    () => () => {
      // Route drawers close by unmounting their slot, without receiving
      // open=false. Treat that removal as a completed close as well.
      const shouldRestore = drawerOpenRef.current
        || restoreFrameRef.current !== null
        || restoreTimerRef.current !== null;
      drawerOpenRef.current = false;
      if (restoreFrameRef.current !== null) {
        window.cancelAnimationFrame(restoreFrameRef.current);
      }
      if (restoreTimerRef.current !== null) {
        window.clearTimeout(restoreTimerRef.current);
      }
      if (shouldRestore) restoreRememberedFocus();
    },
    [restoreRememberedFocus],
  );

  return (
    <Drawer.Root
      open={open}
      onOpenChange={handleOpenChange}
      modal
      autoFocus
    >
      {trigger ? <Drawer.Trigger asChild>{trigger}</Drawer.Trigger> : null}
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-[var(--z-overlay)] bg-black/45" />
        <Drawer.Content
          onEscapeKeyDown={onEscapeKeyDown}
          asChild
          onPointerDownOutside={(event) => {
            // Radix dispatches this on the pressed element. A toast sits
            // outside the drawer in the DOM but belongs to the same task.
            if (
              event.target instanceof Element
              && event.target.closest("[data-sonner-toaster]")
            ) event.preventDefault();
          }}
          aria-modal="true"
          data-drawer-surface={surface}
          data-drawer-width={width}
          {...(subtitle ? {} : { "aria-describedby": undefined })}
          onCloseAutoFocus={(event) => {
            if (!(getReturnFocusTarget?.() ?? returnFocusRef.current)?.isConnected) return;
            event.preventDefault();
            if (
              drawerOpenRef.current
              || restoreFrameRef.current !== null
              || restoreTimerRef.current !== null
            ) restoreRememberedFocus();
          }}
        >
          <SheetPanel docked surface={surface} width={width} leaveTo={ownsHistoryLayer ? historyLayer.leaveTo : undefined}>
            <div aria-hidden className="mx-auto mt-2">
              <SheetGrip />
            </div>
            <Drawer.Close asChild aria-label={`Close ${title}`}>
              <button
                type="button"
                aria-label={`Close ${title}`}
                className="absolute top-2 z-10 grid h-11 w-11 place-items-center rounded-[var(--app-radius-md)] border border-[var(--app-control-border)] bg-[var(--app-bg-elevated-solid)] text-[var(--app-ink-2)] transition-colors hover:bg-[var(--app-bg-sunken)]"
                style={{ right: "max(0.75rem, env(safe-area-inset-right, 0px))" }}
              >
                <X className="size-4.5" strokeWidth={2} aria-hidden />
              </button>
            </Drawer.Close>
            <SheetContent
              flush
              title={title}
              subtitle={subtitle}
              bareHeader={bareHeader}
              Title={Drawer.Title}
              Description={Drawer.Description}
            >
              {children}
            </SheetContent>
          </SheetPanel>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

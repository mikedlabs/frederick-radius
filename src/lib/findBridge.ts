export type FindTarget = "global" | "map";

type FindWindow = Window & { __frPendingFind?: FindTarget };

/**
 * Keep a search request until the surface that owns it is ready. The header
 * action and a heavy map can hydrate at different times; a plain custom event
 * disappears when it fires before the receiver subscribes.
 */
export function requestFind(target: FindTarget): void {
  const win = window as FindWindow;
  win.__frPendingFind = target;
  win.dispatchEvent(new CustomEvent(target === "map" ? "fr:focus-map-search" : "fr:open-search"));
}

export function consumeFindRequest(target: FindTarget): boolean {
  const win = window as FindWindow;
  if (win.__frPendingFind !== target) return false;
  delete win.__frPendingFind;
  return true;
}

/** Warm the global Find workspace chunk ahead of click without coupling launchers to TopBar. */
export function preloadFindOverlay(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("fr:preload-search"));
}

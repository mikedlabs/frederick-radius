"use client";

import { useSyncExternalStore } from "react";
import { WifiOff } from "lucide-react";

function subscribeOnlineStatus(callback: () => void): () => void {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getOnlineSnapshot(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

function getServerOnlineSnapshot(): boolean {
  return true;
}

/**
 * Subtle hardware-instrument pill displayed only when network connectivity drops.
 */
export default function OfflineStatusPill() {
  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    getServerOnlineSnapshot,
  );

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-offline-status-pill
      className="telemetry-mono pointer-events-none fixed left-1/2 top-3 flex -translate-x-1/2 items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold"
      style={{
        zIndex: "var(--z-toast)",
        borderColor: "var(--app-border)",
        background: "var(--app-bg-elevated-solid)",
        color: "var(--app-live-text)",
        boxShadow: "var(--app-elev-3)",
      }}
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>Offline: Viewing Cached Radius</span>
    </div>
  );
}

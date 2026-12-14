"use client";

import { useSyncExternalStore } from "react";
import { Moon, Search, Sun } from "lucide-react";
import { MUNICIPALITIES } from "@/data/municipalities";
import { applyAppearance, getAppearance, subscribeAppearance } from "@/lib/appearance";
import { haptic } from "@/lib/haptics";

interface FloatingStatusCapsuleProps {
  selectedTownSlug: string | null;
  onSelectTown: (slug: string | null) => void;
  telemetryBadge: string;
  hasWeatherAlert?: boolean;
  onOpenSearch: () => void;
  compact?: boolean;
}

const COUNTY_COMMUNITIES = MUNICIPALITIES;

/**
 * Minimal floating hardware-tactile status capsule:
 * [Municipality Lens] · [Live Temp / Golden Hour / Alert Pill] · [Cmd+K Search] · [Theme Toggle]
 */
export default function FloatingStatusCapsule({
  selectedTownSlug,
  onSelectTown,
  telemetryBadge,
  hasWeatherAlert = false,
  onOpenSearch,
  compact = false,
}: FloatingStatusCapsuleProps) {
  const appearance = useSyncExternalStore(
    subscribeAppearance,
    getAppearance,
    () => "dark",
  );
  const isDark = appearance === "dark";

  return (
    <div
      data-floating-status-capsule
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className={
        compact
          ? "flex items-center justify-between gap-1.5"
          : "pointer-events-auto flex items-center justify-between gap-[6px] rounded-[var(--app-radius-lg)] border px-[8px] py-[4px]"
      }
      style={
        compact
          ? undefined
          : {
              borderColor: "var(--app-border)",
              background: "var(--app-bg-elevated-solid)",
              boxShadow: "var(--app-elev-3)",
            }
      }
    >
      {/* 1. Municipality Lens Switcher (Whole county + all 13 Frederick County communities) */}
      <label className="relative flex min-w-0 shrink items-center">
        <span className="sr-only">Select Frederick County municipality</span>
        <select
          data-municipality-lens-select
          aria-label="Municipality lens"
          value={selectedTownSlug ?? "county"}
          onChange={(e) => {
            haptic("light");
            const val = e.target.value;
            onSelectTown(val === "county" ? null : val);
          }}
          className="tap-44 tactile-press h-[44px] min-w-0 max-w-[148px] truncate rounded-[var(--app-radius-md)] border px-[8px] py-[4px] text-[12.5px] font-bold sm:max-w-[180px]"
          style={{
            borderColor: "var(--app-border)",
            background: "var(--app-surface-interactive)",
            color: "var(--app-ink)",
          }}
        >
          <option value="county">Whole county</option>
          {COUNTY_COMMUNITIES.map((town) => (
            <option key={town.slug} value={town.slug}>
              {town.name}
            </option>
          ))}
        </select>
      </label>

      {/* 2. Live Golden Hour / Weather Telemetry Pill */}
      <div
        data-capsule-telemetry-pill
        className="telemetry-mono hidden min-h-[34px] shrink-0 items-center rounded-[var(--app-radius-md)] border px-[8px] text-[11px] font-semibold min-[360px]:inline-flex"
        style={{
          borderColor: hasWeatherAlert ? "var(--app-signal)" : "var(--app-border)",
          background: "var(--app-bg-sunken)",
          color: hasWeatherAlert ? "var(--app-link)" : "var(--app-live-text)",
        }}
      >
        <span className="max-w-[116px] truncate">{telemetryBadge}</span>
      </div>

      {/* 3. Cmd+K Search + Obsidian/Daylight Toggle */}
      <div className="flex shrink-0 items-center gap-[4px]">
        <button
          type="button"
          data-capsule-search-trigger
          aria-label="Search venues, events, or natural language queries (Command K)"
          onClick={() => {
            haptic("light");
            onOpenSearch();
          }}
          className={
            compact
              ? "tap-44 tactile-press inline-flex h-11 w-11 items-center justify-center rounded-[var(--app-radius-md)] border text-[12px] font-semibold"
              : "tap-44 tactile-press inline-flex h-[44px] min-w-[44px] items-center justify-center gap-[6px] rounded-[var(--app-radius-md)] border px-[8px] text-[12px] font-semibold"
          }
          style={{
            borderColor: "var(--app-border)",
            background: "var(--app-surface-interactive)",
            color: "var(--app-ink)",
          }}
        >
          <Search className="h-[18px] w-[18px] shrink-0" strokeWidth={2} aria-hidden />
          {!compact && <span className="telemetry-mono hidden text-[11px] sm:inline">⌘K</span>}
        </button>

        <button
          type="button"
          data-capsule-theme-toggle
          aria-label={isDark ? "Switch to Editorial Daylight" : "Switch to Obsidian Studio Dark"}
          title={isDark ? "Switch to Editorial Daylight" : "Switch to Obsidian Studio Dark"}
          onClick={() => {
            haptic("light");
            applyAppearance(isDark ? "light" : "dark");
          }}
          className="tap-44 tactile-press inline-flex h-[44px] w-[44px] items-center justify-center rounded-[var(--app-radius-md)] border"
          style={{
            borderColor: "var(--app-border)",
            background: "var(--app-surface-interactive)",
            color: "var(--app-ink)",
          }}
        >
          {isDark ? (
            <Sun className="h-4 w-4" strokeWidth={2} aria-hidden />
          ) : (
            <Moon className="h-4 w-4" strokeWidth={2} aria-hidden />
          )}
        </button>
      </div>
    </div>
  );
}

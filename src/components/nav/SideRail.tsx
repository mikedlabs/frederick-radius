"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { canonicalRoutePathname } from "@/lib/canonical-pathname";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  BusFront,
  ChevronDown,
  ChevronUp,
  Compass,
  LocateFixed,
  MapPin,
  PanelLeftClose,
  PanelLeftOpen,
  SquareParking,
} from "lucide-react";
import { MUNICIPALITIES } from "@/data/municipalities";
import { haptic } from "@/lib/haptics";
import { warmEventsBrowse } from "@/lib/events/fetchBrowse";
import { warmSavedHydration } from "@/lib/saved/hydration-cache";
import { cancelPrimaryTabResume, preparePrimaryTabResume, rememberPrimaryTab } from "@/lib/primary-tab-session";
import { getScope, scopeTownSlug, subscribeScopeChange, type Scope } from "@/lib/scope";
import { commitLocationScope } from "./locationScopeNavigation";
import { isPlainPrimaryNavigation } from "./BottomNav";
import { TABS, shouldPrefetchGlobalNavigation, tabIndexForPath } from "./tabs";
import styles from "./NavChrome.module.css";

const RAIL_COLLAPSE_KEY = "fr:sidebar-collapsed:v1";

const QUICK_TOWNS: ReadonlyArray<{ slug: string | null; label: string }> = [
  { slug: null, label: "Whole county" },
  { slug: "frederick", label: "Frederick" },
  { slug: "brunswick", label: "Brunswick" },
  { slug: "middletown", label: "Middletown" },
  { slug: "thurmont", label: "Thurmont" },
  { slug: "new-market", label: "New Market" },
  { slug: "urbana", label: "Urbana" },
];

const PRIMARY_TOWN_SLUGS = new Set([
  "frederick",
  "brunswick",
  "middletown",
  "thurmont",
  "new-market",
  "urbana",
]);

const MORE_TOWNS = MUNICIPALITIES.filter((m) => !PRIMARY_TOWN_SLUGS.has(m.slug)).map((m) => ({
  slug: m.slug,
  label: m.name,
}));

const UTILITY_LINKS = [
  { href: "/compass", label: "All tools", icon: Compass },
  { href: "/parking", label: "Parking", icon: SquareParking },
  { href: "/transit", label: "Transit", icon: BusFront },
] as const;

function warmPrimaryTabDestination(href: string) {
  if (href === "/events") warmEventsBrowse();
  else if (href === "/my-radius") warmSavedHydration();
}

/**
 * Responsive left navigation rail and collapsible desktop field-guide sidebar.
 *
 * - Phone (<768px): hidden (BottomNav owns primary thumb navigation).
 * - Tablet / foldable (768px-1199px): fixed 72px icon+label rail freeing the
 *   bottom edge for maps and sheets.
 * - Desktop (>=1200px): collapsible 228px labeled field-guide sidebar with
 *   primary chapters, one-click town scope switches, and utility links.
 */
export default function SideRail() {
  const pathname = canonicalRoutePathname(usePathname());
  const router = useRouter();
  const realIdx = tabIndexForPath(pathname);
  const allowPrefetch = shouldPrefetchGlobalNavigation(pathname);
  const [pendingIdx, setPendingIdx] = useState<number | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [showAllTowns, setShowAllTowns] = useState(false);
  const activeScope = useSyncExternalStore(subscribeScopeChange, getScope, () => null);
  const activeTown = scopeTownSlug(activeScope);
  const activeInMoreTowns = Boolean(activeTown && !PRIMARY_TOWN_SLUGS.has(activeTown));

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- pathname completion clears the optimistic destination
    setPendingIdx(null);
  }, [pathname]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(RAIL_COLLAPSE_KEY) === "1";
      // eslint-disable-next-line react-hooks/set-state-in-effect -- post-mount preference sync
      setCollapsed(saved);
      document.documentElement.dataset.railCollapsed = saved ? "true" : "false";
    } catch {
      // Storage unavailable; stay expanded.
    }
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      document.documentElement.dataset.railCollapsed = next ? "true" : "false";
      try {
        window.localStorage.setItem(RAIL_COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "b") {
        const target = event.target as HTMLElement | null;
        if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
          return;
        }
        event.preventDefault();
        toggleCollapsed();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleCollapsed]);

  const applyScopeChoice = (next: Scope) => {
    haptic("light");
    commitLocationScope(next, router);
  };

  const applyTown = (slug: string | null) => {
    applyScopeChoice(slug ? `town:${slug}` : "county");
  };

  return (
    <aside
      aria-label="Field guide navigation"
      data-side-rail
      data-collapsed={collapsed ? "true" : "false"}
      className={`${styles.railShell} pointer-events-none fixed bottom-0 left-0 hidden md:flex`}
      style={{
        zIndex: "var(--z-nav)",
        top: "calc(env(safe-area-inset-top, 0px) + var(--app-topbar-h) + 1px)",
      }}
    >
      <div className={`${styles.rail} pointer-events-auto relative flex h-full w-full flex-col`}>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
        {/* Desktop collapse header (visible >= 1200px) */}
        <div className={styles.railHeader}>
          <span className={styles.railSectionLabel}>Guide</span>
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Expand navigation sidebar" : "Collapse navigation sidebar"}
            aria-pressed={collapsed}
            title={collapsed ? "Expand sidebar (Ctrl/⌘B)" : "Collapse sidebar (Ctrl/⌘B)"}
            className={styles.railCollapseBtn}
          >
            {collapsed ? (
              <PanelLeftOpen width={16} height={16} strokeWidth={1.8} aria-hidden />
            ) : (
              <PanelLeftClose width={16} height={16} strokeWidth={1.8} aria-hidden />
            )}
          </button>
        </div>

        <nav
          aria-label="Primary"
          className={styles.railPrimaryNav}
        >
          <ul className={styles.railList}>
            {TABS.map(({ href, label, icon: Icon, prefetch, fillOnActive }, idx) => {
              const isAtDestination = pathname === href || pathname.startsWith(`${href}/`);
              const isRealActive = realIdx === idx;
              const active = isRealActive || pendingIdx === idx;

              return (
                <li key={href} className="flex">
                  <Link
                    href={href}
                    prefetch={allowPrefetch && pathname !== href ? prefetch : false}
                    onPointerEnter={() => {
                      if (allowPrefetch && !isAtDestination) warmPrimaryTabDestination(href);
                    }}
                    onFocus={() => {
                      if (allowPrefetch && !isAtDestination) warmPrimaryTabDestination(href);
                    }}
                    onPointerDown={event => {
                      if (!isAtDestination && isPlainPrimaryNavigation(event.nativeEvent)) {
                        if (allowPrefetch) warmPrimaryTabDestination(href);
                        setPendingIdx(idx);
                      }
                    }}
                    onClick={(event) => {
                      if (event.defaultPrevented || !isPlainPrimaryNavigation(event.nativeEvent)) { setPendingIdx(null); return; }
                      rememberPrimaryTab(`${window.location.pathname}${window.location.search}${window.location.hash}`, window.scrollY);
                      if (pathname === href) {
                        event.preventDefault(); cancelPrimaryTabResume(); setPendingIdx(null); return;
                      }
                      const resume = preparePrimaryTabResume(href);
                      const destination = resume?.href ?? href;
                      const navigate = () => resume ? router.push(destination, { scroll: false }) : router.push(destination);
                      setPendingIdx(idx);
                      haptic("light");
                      if (typeof document !== "undefined" && "startViewTransition" in document) {
                        event.preventDefault();
                        const doc = document as Document & {
                          startViewTransition?: (callback: () => void) => unknown;
                        };
                        doc.startViewTransition?.(navigate);
                      } else if (resume) {
                        event.preventDefault(); navigate();
                      }
                    }}
                    aria-current={isAtDestination ? "page" : undefined}
                    className={`${styles.destination} ${styles.railDestination} relative flex items-center transition`}
                    data-selected={isRealActive ? "true" : "false"}
                    data-pending={pendingIdx === idx && !isRealActive ? "true" : "false"}
                  >
                    <span aria-hidden data-destination-rule className={styles.railRule} />
                    <Icon
                      width={19}
                      height={19}
                      strokeWidth={active ? 2.4 : 1.75}
                      fill={active && fillOnActive ? "currentColor" : "none"}
                      aria-hidden
                      className="shrink-0"
                    />
                    <span className={`${styles.destinationLabel} ${styles.railLabel}`}>
                      {label}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Quick town scope chapter switcher (expanded desktop only) */}
        <div className={styles.railSection} data-rail-expanded-only>
          <p className={styles.railSectionLabel}>Town scope</p>
          <div className={styles.railTownList} role="group" aria-label="Quick town scope">
            <button
              type="button"
              onClick={() => applyScopeChoice("nearme")}
              aria-pressed={activeScope === "nearme"}
              data-active={activeScope === "nearme" ? "true" : "false"}
              className={styles.railTownBtn}
            >
              <LocateFixed width={13} height={13} strokeWidth={1.8} aria-hidden className="shrink-0 opacity-70" />
              <span className="truncate">Near me</span>
            </button>
            {QUICK_TOWNS.map((town) => {
              const isCurrent = town.slug === null
                ? !activeTown && activeScope !== "nearme"
                : activeTown === town.slug;
              return (
                <button
                  key={town.slug ?? "county"}
                  type="button"
                  onClick={() => applyTown(town.slug)}
                  aria-pressed={isCurrent}
                  data-active={isCurrent ? "true" : "false"}
                  className={styles.railTownBtn}
                >
                  <MapPin width={13} height={13} strokeWidth={1.8} aria-hidden className="shrink-0 opacity-70" />
                  <span className="truncate">{town.label}</span>
                </button>
              );
            })}
            {(showAllTowns || activeInMoreTowns) &&
              MORE_TOWNS.map((town) => {
                const isCurrent = activeTown === town.slug;
                return (
                  <button
                    key={town.slug}
                    type="button"
                    onClick={() => applyTown(town.slug)}
                    aria-pressed={isCurrent}
                    data-active={isCurrent ? "true" : "false"}
                    className={styles.railTownBtn}
                  >
                    <MapPin width={13} height={13} strokeWidth={1.8} aria-hidden className="shrink-0 opacity-70" />
                    <span className="truncate">{town.label}</span>
                  </button>
                );
              })}
            {!activeInMoreTowns && (
              <button
                type="button"
                onClick={() => setShowAllTowns((v) => !v)}
                aria-expanded={showAllTowns}
                className={styles.railTownBtn}
              >
                {showAllTowns ? (
                  <ChevronUp width={13} height={13} strokeWidth={1.8} aria-hidden className="shrink-0 opacity-70" />
                ) : (
                  <ChevronDown width={13} height={13} strokeWidth={1.8} aria-hidden className="shrink-0 opacity-70" />
                )}
                <span className="truncate">{showAllTowns ? "Fewer towns" : `All ${MUNICIPALITIES.length} towns`}</span>
              </button>
            )}
          </div>
        </div>

        {/* Footer utilities (expanded desktop only; keeps More menu canonical on smaller screens) */}
        <div className={styles.railFooter} data-rail-expanded-only>
          <p className={styles.railSectionLabel}>Tools</p>
          <div className={styles.railUtilities}>
            {UTILITY_LINKS.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                prefetch={false}
                data-rail-utility
                aria-current={pathname === href ? "page" : undefined}
                className={styles.railUtilityLink}
              >
                <Icon width={16} height={16} strokeWidth={1.75} aria-hidden className="shrink-0" />
                <span>{label}</span>
              </Link>
            ))}
          </div>
        </div>
        </div>
        {/* Dedicated clearance dock for the fixed desktop feedback trigger so
            no scrolled rail utility item can ever render behind it. */}
        <div aria-hidden className="hidden h-16 shrink-0 lg:block" />
      </div>
    </aside>
  );
}

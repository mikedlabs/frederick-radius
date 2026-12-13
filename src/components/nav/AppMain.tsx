"use client";

import { usePathname } from "next/navigation";
import { canonicalRoutePathname } from "@/lib/canonical-pathname";
import ErrorBoundary from "@/components/ui/ErrorBoundary";
import AppFooter from "@/components/nav/AppFooter";
import WideOutingRail from "@/components/nav/WideOutingRail";
import { shouldShowBottomNav } from "@/components/nav/BottomNav";

/**
 * The app's content frame.
 *
 * Clears the responsive left navigation rail (`--app-rail-w`: 0px on phones,
 * 72px on tablets/foldables, 228px expanded or 72px collapsed on desktop).
 * On wide desktop (>= 1536px / 2xl), reading routes expand into the SATNA #4
 * 3-column field-guide spread: Left navigation rail | Center main guide | Right
 * persistent Saved Outing & quick filter rail. Full-bleed routes (/map) meet
 * the left rail flush with no right gutter.
 */
const FULL_BLEED_ROUTES = new Set<string>(["/map"]);
const PRIMARY_TAB_ROUTES = new Set<string>(["/today", "/map", "/events", "/my-radius"]);

export type AppMainMode = "reading" | "full-bleed";

export function appMainModeForPath(pathname: string): AppMainMode {
  if (FULL_BLEED_ROUTES.has(pathname)) return "full-bleed";
  return "reading";
}

export default function AppMain({ children }: { children: React.ReactNode }) {
  const pathname = canonicalRoutePathname(usePathname());
  const mode = appMainModeForPath(pathname);
  const fullBleed = mode !== "reading";
  const singleColumn = pathname === "/today" || pathname === "/events";
  const bottomNavVisible = shouldShowBottomNav(pathname);

  return (
    <div
      data-app-shell-frame
      style={{ paddingInlineStart: "var(--app-rail-w, 0px)" }}
    >
      {fullBleed ? (
        <main
          id="main-content"
          tabIndex={-1}
          data-bottom-nav-reserve="false"
          data-app-main-mode={mode}
          data-app-primary-tab={PRIMARY_TAB_ROUTES.has(pathname) ? pathname : undefined}
          className="px-0"
          style={{ paddingBottom: 0 }}
        >
          <ErrorBoundary>{children}</ErrorBoundary>
        </main>
      ) : (
        <div className={singleColumn
          ? "mx-auto max-w-screen-xl"
          : "mx-auto max-w-screen-md lg:max-w-screen-lg 2xl:grid 2xl:max-w-[1560px] 2xl:grid-cols-[minmax(0,1fr)_328px] 2xl:items-start 2xl:gap-8 2xl:px-7"}>
          <main
            id="main-content"
            tabIndex={-1}
            data-bottom-nav-reserve={bottomNavVisible ? "true" : "false"}
            data-app-main-mode={mode}
            data-app-primary-tab={PRIMARY_TAB_ROUTES.has(pathname) ? pathname : undefined}
            className="app-main-reading min-w-0 pt-4 sm:pt-6"
          >
            <ErrorBoundary>{children}</ErrorBoundary>
            <AppFooter />
          </main>
          {!singleColumn && <WideOutingRail />}
        </div>
      )}
    </div>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { canonicalRoutePathname } from "@/lib/canonical-pathname";
import { usePrimaryTabLoading } from "./usePrimaryTabLoading";
import { TABS, tabIndexForPath } from "./tabs";
import styles from "./NavChrome.module.css";

export function shouldShowBottomNav(
  _pathname: string,
  contextualActionBarPresent = false,
): boolean {
  return !contextualActionBarPresent;
}

/**
 * Mobile primary navigation as a compact field-guide index strip.
 *
 * Four stable destinations sit on a flat bar on the page ground with one
 * top hairline. The selected destination is marked by a 2px coral rule
 * across the top of its column, a 700 label and a heavier icon stroke,
 * while search keeps its single doorway in the page or top bar.
 */
export default function BottomNav() {
  const pathname = canonicalRoutePathname(usePathname());
  const realIdx = tabIndexForPath(pathname);
  const activeTab = TABS[realIdx]?.href;
  const { tabProps, pendingHref } = usePrimaryTabLoading(pathname);

  if (!shouldShowBottomNav(pathname)) return null;

  return (
    <>
      {/* CSS owns the streamed-page handoff: as soon as a contextual bar
          appears, the normal nav is not painted or exposed to assistive tech.
          It stays in the React tree so a streamed detail-to-list transition
          cannot strand the next page without primary navigation. */}
      <style>{`
        @media (max-width: 47.999rem) {
          html:has([data-mobile-action-bar]) [data-bottom-nav-shell] {
            display: none;
          }
        }
      `}</style>
      <div
        data-bottom-nav-shell
        data-guide-dock={activeTab === "/today" || activeTab === "/events" || undefined}
        className={`${styles.dockShell} fixed inset-x-0 bottom-0 md:hidden`}
        style={{
          zIndex: "var(--z-nav)",
          paddingBottom: "env(safe-area-inset-bottom, 0px)",
          paddingLeft: "env(safe-area-inset-left, 0px)",
          paddingRight: "env(safe-area-inset-right, 0px)",
        }}
      >
        <nav
          aria-label="Primary"
          aria-busy={pendingHref !== null}
          className={`${styles.dock} relative mx-auto max-w-screen-md`}
        >
          <ul className="mx-auto grid max-w-screen-md grid-cols-4">
            {TABS.map(({ href, label, icon: Icon, prefetch, fillOnActive }, idx) => {
              const isAtDestination = pathname === href || pathname.startsWith(`${href}/`);
              const active = realIdx === idx;

              return (
                <li key={href} className="flex">
                  <Link
                    href={href}
                    {...tabProps(href, prefetch)}
                    aria-current={isAtDestination ? "page" : undefined}
                    data-press-target="tab"
                    data-pending={pendingHref === href ? "true" : "false"}
                    className={`${styles.destination} relative flex h-14 w-full flex-col items-center justify-center gap-1 text-center transition-colors duration-[var(--app-dur-fast)] ease-[var(--app-ease-out)]`}
                    data-selected={active ? "true" : "false"}
                  >
                    {/* Plain tool: the selected destination is marked by a
                        2px coral rule across the top of its column, a 700
                        label and a heavier icon stroke. */}
                    <span aria-hidden data-destination-rule className={styles.destinationRule} />
                    <span data-press-face className="flex flex-col items-center justify-center gap-1">
                      <Icon
                        width={20}
                        height={20}
                        strokeWidth={active ? 2.5 : 1.75}
                        fill={active && fillOnActive ? "currentColor" : "none"}
                        aria-hidden
                      />
                      <span className={`${styles.destinationLabel} text-[0.6875rem] leading-tight`}>
                        {label}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </>
  );
}

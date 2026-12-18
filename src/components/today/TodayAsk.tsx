"use client";

import Link from "next/link";
import { ArrowRight, Clock3, Footprints, Route, Search } from "lucide-react";
import { preloadFindOverlay, requestFind } from "@/lib/findBridge";
import { haptic } from "@/lib/haptics";
import PracticalIllustration from "./PracticalIllustration";
import BrowsePlacesDisclosure from "./BrowsePlacesDisclosure";
import { useId, useSyncExternalStore, type ReactNode } from "react";
import { getScope, scopeToParam, subscribeScopeChange, type Scope } from "@/lib/scope";
import styles from "./TodayAsk.module.css";

const subscribeReady = () => () => {};

/**
 * Today has one doorway for a named place, a category, or a full question.
 * The global Find surface decides whether the request belongs in deterministic
 * search or the reasoning workspace. People never have to choose the tool.
 *
 * The full category index and practical shortcuts can be composed separately
 * without creating a second request doorway.
 */
export default function TodayAsk({
  children,
  embedded = false,
  showQuickNeeds = true,
  density = "standard",
  shortcut,
}: {
  children?: ReactNode;
  embedded?: boolean;
  showQuickNeeds?: boolean;
  density?: "standard" | "arrival" | "header";
  shortcut?: "Meta+K" | "Control+K";
}) {
  const findInteractionReady = useSyncExternalStore(subscribeReady, () => true, () => false);
  return (
    <section
      id="find-radius"
      aria-labelledby="today-find-heading"
      data-surface-row={embedded ? "find" : undefined}
      data-find-density={density}
      className={`${styles.find} ${embedded ? "" : styles.standalone} ${density === "header" ? styles.headerFind : density === "arrival" ? styles.arrival : ""}`}
    >
      <h2 id="today-find-heading" className="sr-only">
        Find what you need
      </h2>

      <Link
        href="/search"
        prefetch={false}
        data-find-interaction-ready={findInteractionReady ? "true" : "false"}
        onPointerEnter={preloadFindOverlay}
        onFocus={preloadFindOverlay}
        onPointerDown={preloadFindOverlay}
        onClick={(event) => {
          if (
            event.button !== 0
            || event.altKey
            || event.ctrlKey
            || event.metaKey
            || event.shiftKey
          ) return;
          event.preventDefault();
          // Touch activation need not focus links. The shared Find owner
          // captures the active element to restore this exact launcher.
          event.currentTarget.focus({ preventScroll: true });
          haptic("light");
          requestFind("global");
        }}
        aria-label="Find a place, service, event, or answer"
        aria-keyshortcuts={shortcut}
        aria-haspopup={findInteractionReady ? "dialog" : undefined}
        className={styles.launcher}
      >
        <span
          aria-hidden
          className={styles.searchIcon}
        >
          <Search className="h-6 w-6" strokeWidth={1.8} />
        </span>
        {density === "header" && <span>Find<span className={styles.askLabel}> or ask</span></span>}
        {shortcut && <kbd aria-hidden>{shortcut === "Meta+K" ? "⌘K" : "Ctrl K"}</kbd>}
        {density !== "header" && <span className="min-w-0 flex-1">
          <span className={styles.prompt}>
            Find what you need
          </span>
          {density === "standard" && <span className={styles.hint}>
            Search a name, a need, or a question.
          </span>}
        </span>}
        {density !== "header" && <ArrowRight
          className={`h-4 w-4 shrink-0 ${styles.launcherArrow}`}
          strokeWidth={2.25}
          aria-hidden
        />}
      </Link>

      {showQuickNeeds ? <TodayQuickNeeds>{children}</TodayQuickNeeds> : null}
    </section>
  );
}

/** The same utility doors can lead discovery without repeating below it. */
export function TodayQuickNeeds({
  children,
  showShortcuts = true,
  section = "all",
  initialScope,
}: {
  children?: ReactNode;
  showShortcuts?: boolean;
  section?: "all" | "primary" | "services";
  initialScope?: Scope;
}) {
  const scope = useSyncExternalStore(subscribeScopeChange, getScope, () => initialScope ?? null) ?? initialScope;
  const primary = section === "primary";
  const openHref = scope && scope !== "county" ? `/open-now?in=${scopeToParam(scope)}` : "/open-now";
  const id = useId();
  const planHref = `/ask?q=${encodeURIComponent("Plan the next two hours")}${scope ? `&in=${scopeToParam(scope)}` : ""}`;
  return (
    <div data-today-quick-needs={section} className={primary ? styles.primary : styles.find}>
      {showShortcuts ? <div
        className={primary ? styles.primaryTools : styles.shortcuts}
        role="group"
        aria-label={primary ? "Start here" : "Quick needs"}
      >
        {section !== "services" && <Link href={openHref} prefetch={false} className={primary ? styles.primaryLink : styles.shortcut}
          aria-labelledby={`${id}-hours`} aria-describedby={`${id}-hours-detail`}>
          {primary ? <Clock3 aria-hidden /> : <PracticalIllustration kind="hours" />}
          <span className={styles.toolCaption}><strong id={`${id}-hours`}>Open now</strong>
            <small className={primary ? "sr-only" : undefined} id={`${id}-hours-detail`}>Places by their listed hours</small></span>
        </Link>}
        {!primary && <Link href="/amenities" prefetch={false} className={styles.shortcut}
          aria-labelledby={`${id}-essentials`} aria-describedby={`${id}-essentials-detail`}>
          <PracticalIllustration kind="essentials" />
          <span className={styles.toolCaption}><strong id={`${id}-essentials`}>Public essentials</strong>
            <small id={`${id}-essentials-detail`}>Restrooms, water &amp; seating</small></span>
        </Link>}
        {section !== "services" && <Link href={planHref} prefetch={false} className={primary ? styles.primaryLink : styles.shortcut}
          aria-labelledby={`${id}-outing`} aria-describedby={`${id}-outing-detail`}>
          {primary ? <Route aria-hidden /> : <PracticalIllustration kind="outing" />}
          <span className={styles.toolCaption}><strong id={`${id}-outing`}>Plan a few hours</strong>
            <small className={primary ? "sr-only" : undefined} id={`${id}-outing-detail`}>Ask for a two-hour outing</small></span>
        </Link>}
        {primary && <Link href="/today/two-hours-downtown" prefetch={false} className={styles.primaryLink}>
          <Footprints aria-hidden /><strong>Walk downtown</strong>
        </Link>}
        {!primary && <Link href="/contacts" prefetch={false} className={styles.shortcut}
          aria-labelledby={`${id}-services`} aria-describedby={`${id}-services-detail`}>
          <PracticalIllustration kind="services" />
          <span className={styles.toolCaption}><strong id={`${id}-services`}>Local services</strong>
            <small id={`${id}-services-detail`}>City &amp; county contacts</small></span>
        </Link>}
      </div> : null}

      {children ? (
        <BrowsePlacesDisclosure embedded>{children}</BrowsePlacesDisclosure>
      ) : null}
    </div>
  );
}

"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { readLinkedEventMap } from "@/components/event/linkedEventLocation";
import { isResolvableEventSlug } from "@/lib/events/resolvable-event-slug";
import { ArrowLeft } from "lucide-react";
import { browseReturnLabel, normalizeBrowseReturnTo } from "@/lib/browse-return";
import { markBrowseScrollReturn } from "@/lib/browse-scroll-return";

/**
 * Restores the originating listing and its query, scope, and filters.
 *
 * This stays a client island so the closed, statically generated place catalog
 * does not become dynamic merely to read a visitor-specific query parameter.
 */
export default function MapReturnLink() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const returnTo = normalizeBrowseReturnTo(searchParams.get("returnTo"));
  if (!returnTo) return null;

  const destination = new URL(returnTo, "https://frederick-radius.invalid");
  const map = readLinkedEventMap(destination.hash);
  // The Events map's search exists only in this document. Its canonical
  // occurrence and filters still provide an ordinary usable href in a new tab.
  const linkedEvents = pathname?.startsWith("/events/") && isResolvableEventSlug(pathname.slice("/events/".length))
    && destination.pathname === "/events" && map && (map.selectedId !== null || destination.hash === "#events-map");
  // All other returns use document navigation, including the full Map which
  // must reload the exact camera/query instead of reviving an older segment.
  const ReturnLink = linkedEvents ? Link : "a";

  return (
    <ReturnLink
      {...(linkedEvents ? { prefetch: false } : {})}
      href={returnTo}
      onClick={(event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        markBrowseScrollReturn(returnTo);
      }}
      className="tap-44-y -ml-1 inline-flex items-center gap-1.5 px-1 text-[12.5px] font-semibold"
      style={{ color: "var(--app-link)" }}
    >
      <ArrowLeft className="h-4 w-4" strokeWidth={2.25} aria-hidden />
      {browseReturnLabel(returnTo)}
    </ReturnLink>
  );
}

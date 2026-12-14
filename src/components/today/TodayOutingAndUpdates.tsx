import Link from "next/link";

/** Put contribution links after the visitor's decisions. Counts and coverage
 * belong with the actual events, hours and county status they describe. */
export default function TodayOutingAndUpdates() {
  return (
    <nav aria-label="Local business and organizer listings" data-today-claim-listing
      className="flex flex-wrap items-center gap-x-5 border-t pt-1 text-sm font-semibold"
      style={{ borderColor: "var(--app-border)", color: "var(--app-link)" }}>
      <Link href="/submit/place" prefetch={false} className="tap-44 inline-flex min-h-11 items-center">Add or fix your listing</Link>
      <Link href="/submit/event" prefetch={false} className="tap-44 inline-flex min-h-11 items-center">Add an event</Link>
    </nav>
  );
}

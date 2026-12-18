import Link from "next/link";
import OfferEvidence from "@/components/happy/OfferEvidence";
import { ChevronRight } from "lucide-react";
import { PlaceMedallion } from "@/components/place/PlaceMedallion";
import type { TodaysDeal } from "@/lib/loaders/todaysDeals";
import { scheduledDeal } from "@/lib/today/dealAvailability";
import { OfferSchedule, OfferUntil } from "./OfferSchedule";

/**
 * Today's specials as a direct, scan-first ledger. Offer, venue, and timing
 * stay visible without expanding anything; the whole row opens the place.
 */
const MAX_ROWS = 3;
const EMBEDDED_MAX_ROWS = 2;

const STATUS_COLOR = {
  now: "var(--app-positive)",
  later: "var(--app-accent-press)",
  today: "var(--app-ink-3)",
  earlier: "var(--app-ink-3)",
  unconfirmed: "var(--app-ink-3)",
} as const;

export default function TodaysDealsStack({
  deals,
  weekday,
  now,
  embedded = false,
}: {
  deals: TodaysDeal[];
  weekday: string;
  now: Date;
  embedded?: boolean;
}) {
  // Use the same clock and offer evidence as the surrounding utility band.
  const actionable = deals.flatMap((deal, index) => {
    const timing = scheduledDeal(deal, weekday, now);
    return timing ? [{ deal, index, ...timing }] : [];
  });
  const shown = actionable
    .sort((a, b) => a.availability.rank - b.availability.rank || a.index - b.index)
    .slice(0, embedded ? EMBEDDED_MAX_ROWS : MAX_ROWS);
  if (shown.length === 0) return null;
  return (
    <OfferSchedule checkedAt={now.getTime()} deadlines={shown.map(item => item.expiresAt)}
      fallback={<Link href="/search?q=food" className="tap-44">Find food nearby</Link>}>
    <section aria-labelledby="today-specials-heading" className="space-y-3">
      <div className="flex items-end justify-between gap-3 px-0.5">
        <div>
          <h3
            id="today-specials-heading"
            className={`${embedded ? "text-lead font-sans font-semibold" : "text-title font-sans"} leading-tight tracking-[-0.01em]`}
            style={{ color: "var(--app-ink)" }}
          >
            Specials
          </h3>
        </div>
      </div>

      <ol
        className="overflow-hidden rounded-[var(--app-radius-lg)] border bg-[var(--app-bg-elevated)]"
        style={{
          borderColor: "var(--app-border)",
          boxShadow: "var(--app-elev-1), var(--app-edge), var(--app-hi)",
        }}
      >
          {shown.map(({ deal, availability, expiresAt }) => {
            const category = deal.category ?? "restaurant";
            return (
              <OfferUntil key={deal.slug} expiresAt={expiresAt}>
              <li
                className="border-b last:border-b-0"
                style={{ borderColor: "var(--app-border)" }}
              >
                <Link
                  href={`/places/${deal.slug}`}
                  className="group flex min-h-[88px] items-start gap-3 px-3.5 py-3.5 text-left transition-colors hover:bg-[var(--app-bg-sunken)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--app-brand)]"
                >
                  <PlaceMedallion
                    requireCurrentAppearance
                    appearanceAsOf={now}
                    place={{
                      slug: deal.slug,
                      name: deal.name,
                      category,
                      google_photo_url: deal.photo,
                    }}
                    size={44}
                    className="mt-0.5"
                  />

                  <span className="min-w-0 flex-1">
                    {/* text-wrap pretty: multi-line deal headlines ("… by the
                        bottle / only") otherwise orphan their last word. */}
                    <span
                      className="block font-sans text-lead font-semibold leading-[1.22] tracking-[-0.01em] [text-wrap:pretty]"
                      style={{ color: "var(--app-ink)" }}
                    >
                      {deal.headline}
                    </span>
                    <span
                      className="mt-1 block text-small font-semibold leading-snug"
                      style={{ color: "var(--app-ink-2)" }}
                    >
                      {deal.name}
                      {deal.town ? (
                        <span className="font-normal" style={{ color: "var(--app-ink-3)" }}>
                          {" · "}
                          {deal.town}
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-meta-lg leading-none">
                      <span
                        className="inline-flex items-center gap-1.5 font-semibold"
                        style={{ color: STATUS_COLOR[availability.state] }}
                      >
                        <span
                          aria-hidden
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ background: STATUS_COLOR[availability.state] }}
                        />
                        {availability.label}
                      </span>
                      {availability.when ? (
                        <span className="font-mono tabular-nums" style={{ color: "var(--app-ink-2)" }}>
                          {availability.when}
                        </span>
                      ) : null}
                      {deal.terms ? (
                        <span style={{ color: "var(--app-ink-3)" }}>{deal.terms}</span>
                      ) : null}
                    </span>
                    <OfferEvidence note={deal} subject="Special" now={now} />
                  </span>

                  <ChevronRight
                    aria-hidden
                    className="mt-1 h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5"
                    strokeWidth={2.25}
                    style={{ color: "var(--app-ink-3)" }}
                  />
                </Link>
              </li>
              </OfferUntil>
            );
          })}
      </ol>

      <Link
        href="/search?q=food"
        className="tap-44 flex min-h-11 items-center justify-between px-0.5 text-meta-lg font-semibold"
        style={{ color: "var(--app-link)" }}
      >
        Find food nearby
        <ChevronRight className="h-4 w-4 shrink-0" strokeWidth={2.25} aria-hidden />
      </Link>
    </section>
    </OfferSchedule>
  );
}

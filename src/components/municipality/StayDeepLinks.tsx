import { BedDouble, ExternalLink } from "lucide-react";
import IconStamp from "@/components/ui/IconStamp";

/**
 * StayDeepLinks — a small "Where to stay" card with pre-filtered
 * search deep links to the three major short-term-rental platforms
 * + Booking.com for hotels.
 *
 * Why deep links instead of an integration?
 *   - Airbnb / VRBO / Booking all have searchable URL patterns that
 *     accept town + state and produce a real result list. No API key,
 *     no contract, no expiring tokens.
 *   - Until we have a Frederick-specific curated rental list of our
 *     own AND a partner program in place, sending visitors to the
 *     platforms is the most useful thing we can do.
 *
 * What this is NOT:
 *   - Not an affiliate link (yet). When we get accepted to Airbnb
 *     Travel Partners or VRBO/Expedia Affiliate Network, the URLs
 *     here become the place to add the campaign id. Until then,
 *     vanilla search URLs — no tracking pixels, no monetization.
 *   - Not a recommendation. We're not vouching for any specific
 *     rental on those platforms — that's the platforms' job. We
 *     just lower the friction of finding one in {town}.
 *
 * Mounted on /m/[municipality] as a footer card so visitors who
 * scrolled the whole town page get a "by the way, where do I sleep?"
 * answer in one tap. Doesn't appear elsewhere — residents browsing
 * their own town don't need this.
 */
export default function StayDeepLinks({
  townName,
  townSlug,
  compact = false,
}: {
  townName: string;
  townSlug: string;
  compact?: boolean;
}) {
  // URL builders. Each platform has a slightly different shape:
  //   - Airbnb: free-text town search via path slug
  //   - VRBO:   "vacation-rentals/usa/maryland/<county-or-town>" path
  //   - Booking: query string ?ss=<text>
  const airbnbUrl = `https://www.airbnb.com/s/${encodeURIComponent(
    `${townName}--Maryland--United-States`,
  )}/homes`;
  // VRBO supports both town-level and county-level destination URLs;
  // smaller towns don't always have their own page, so we fall back
  // to the broader Frederick County rental search.
  const vrboTownPath = townSlug.toLowerCase().replace(/[^a-z0-9-]/g, "-");
  const vrboUrl = vrboTownPath === "frederick"
    ? "https://www.vrbo.com/vacation-rentals/usa/maryland/capital/frederick"
    : `https://www.vrbo.com/vacation-rentals/usa/maryland/frederick-county`;
  const bookingUrl = `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(
    `${townName}, Maryland`,
  )}`;

  const links: Array<{ label: string; href: string; sub: string }> = [
    {
      label: "Airbnb",
      href: airbnbUrl,
      sub: "Short-term rentals · search opens to results",
    },
    {
      label: "VRBO",
      href: vrboUrl,
      sub: vrboTownPath === "frederick" ? "Frederick rentals page" : "Frederick County rentals",
    },
    {
      label: "Booking.com",
      href: bookingUrl,
      sub: "Hotels + B&Bs · pre-filtered to the area",
    },
  ];

  if (compact) {
    return (
      <section aria-labelledby="stay-deeplinks-heading" className="space-y-2 border-t pt-3" style={{ borderColor: "var(--app-border)" }}>
        <div className="flex items-center gap-2">
          <BedDouble className="h-4 w-4" strokeWidth={2} style={{ color: "var(--app-cool-text)" }} aria-hidden />
          <h3 id="stay-deeplinks-heading" className="text-[15px] font-semibold" style={{ color: "var(--app-ink)" }}>
            Staying in {townName}?
          </h3>
        </div>
        <ul className="flex flex-wrap gap-2">
          {links.map((link) => (
            <li key={link.label}>
              <a
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                className="tap-44 inline-flex items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold"
                style={{ borderColor: "var(--app-border)", color: "var(--app-ink)" }}
              >
                {link.label}
                <ExternalLink className="h-3 w-3" strokeWidth={2.25} aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="stay-deeplinks-heading"
      className="rounded-[var(--app-radius-lg)] border bg-[var(--app-bg-elevated)] p-5"
      style={{ borderColor: "var(--app-border)" }}
    >
      <header className="flex items-start gap-3">
        <IconStamp accent="var(--app-cool)" size="md">
          <BedDouble aria-hidden />
        </IconStamp>
        <div className="min-w-0 flex-1">
          <p
            className="text-[11px] font-bold uppercase tracking-[0.12em]"
            style={{ color: "var(--app-ink-3)" }}
          >
            Where to stay
          </p>
          <h2
            id="stay-deeplinks-heading"
            className="font-serif text-[18px] font-semibold leading-snug tracking-tight"
            style={{ color: "var(--app-ink)" }}
          >
            Find a place to stay in {townName}.
          </h2>
          <p
            className="mt-1 text-[13px] leading-relaxed"
            style={{ color: "var(--app-ink-2)" }}
          >
            Tap a platform. Search opens pre-filtered to {townName}, Maryland.
            We don&apos;t take a cut; these are clean search links.
          </p>
        </div>
      </header>

      <ul className="mt-4 grid gap-2 sm:grid-cols-3">
        {links.map((l) => (
          <li key={l.label}>
            <a
              href={l.href}
              target="_blank"
              rel="noopener noreferrer"
              className="tactile tactile-interactive flex h-full flex-col gap-1 rounded-[var(--app-radius-md)] border p-3 transition active:scale-[0.98]"
              style={{
                borderColor: "var(--app-border)",
                background: "var(--app-bg-sunken)",
              }}
            >
              <span className="flex items-center justify-between gap-2">
                <span
                  className="font-semibold text-[13px]"
                  style={{ color: "var(--app-ink)" }}
                >
                  {l.label}
                </span>
                <ExternalLink
                  className="h-3 w-3 shrink-0"
                  strokeWidth={2.25}
                  aria-hidden
                  style={{ color: "var(--app-ink-3)" }}
                />
              </span>
              <span
                className="text-[11px] leading-snug"
                style={{ color: "var(--app-ink-3)" }}
              >
                {l.sub}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

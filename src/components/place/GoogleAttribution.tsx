import type {
  GoogleAuthorAttribution,
  GooglePhotoAttribution,
} from "@/lib/integrations/google-places";
import GoogleAuthorAvatar from "@/components/place/GoogleAuthorAvatar";

export const GOOGLE_REVIEW_SELECTION_DISCLOSURE =
  "Review selection: 4–5 stars and 40–240 characters; routine logistics topics are deprioritized, then higher ratings and concise length.";

function safeGoogleUrl(value?: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value, "https://www.google.com");
    return url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function safeGoogleReportUrl(value?: string): string | undefined {
  const href = safeGoogleUrl(value);
  if (!href) return undefined;
  const url = new URL(href);
  return /(^|\.)google\.com$/.test(url.hostname) ? url.href : undefined;
}

export function GoogleContentReportLink({
  href,
  label,
  touchTarget = false,
}: {
  href?: string;
  label: "Report photo" | "Report review";
  touchTarget?: boolean;
}) {
  const safeHref = safeGoogleReportUrl(href);
  return safeHref ? (
    <a
      href={safeHref}
      target="_blank"
      rel="noopener noreferrer"
      className={`${touchTarget ? "tap-44-y inline-flex min-h-11 items-center" : ""} underline underline-offset-2`}
    >
      {label}
    </a>
  ) : null;
}
function AuthorLink({
  author,
  showAvatar = false,
  touchTarget = false,
}: {
  author: GoogleAuthorAttribution;
  showAvatar?: boolean;
  touchTarget?: boolean;
}) {
  const href = safeGoogleUrl(author.uri);
  const avatar = safeGoogleUrl(author.photo_uri);
  const name = author.display_name?.trim();
  if (!name) return null;
  const content = (
    <>
      {showAvatar && avatar ? (
        <GoogleAuthorAvatar src={avatar} />
      ) : null}
      <span>{name}</span>
    </>
  );
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`${touchTarget ? "tap-44-y min-h-11" : ""} inline-flex items-center gap-1 underline underline-offset-2`}>
      {content}
    </a>
  ) : <span className="inline-flex items-center gap-1">{content}</span>;
}

export function googlePhotoNameFromUrl(url: string): string | undefined {
  try {
    return new URL(url, "https://frederickradius.app").searchParams.get("name") ?? undefined;
  } catch {
    return undefined;
  }
}

export function googlePhotoAttributionForUrl(
  url: string,
  attributions: GooglePhotoAttribution[],
): GooglePhotoAttribution | undefined {
  const photoName = googlePhotoNameFromUrl(url);
  return photoName
    ? attributions.find((attribution) => attribution.photo_name === photoName)
    : undefined;
}

/** Attribution that stays inside the same visual container as a Google photo. */
export function GooglePhotoAttributionLine({
  attribution,
  placeGoogleMapsUri,
  compact = false,
  showAvatar = !compact,
  touchTarget = false,
}: {
  attribution?: GooglePhotoAttribution;
  placeGoogleMapsUri?: string;
  compact?: boolean;
  showAvatar?: boolean;
  touchTarget?: boolean;
}) {
  const authors = attribution?.authors.filter((author) => author.display_name?.trim()) ?? [];
  const sourceHref = safeGoogleUrl(attribution?.google_maps_uri ?? placeGoogleMapsUri);

  return (
    <span
      data-inline-prose
      className={compact ? "text-xs leading-none" : "text-xs leading-tight"}
    >
      {authors.length > 0 && (
        <>
          Photo by {authors.map((author, index) => (
            <span key={`${author.uri ?? author.display_name}-${index}`}>
              {index > 0 ? ", " : ""}
              <AuthorLink author={author} showAvatar={showAvatar} touchTarget={touchTarget} />
            </span>
          ))}{" "}·{" "}
        </>
      )}
      {sourceHref ? (
        <a href={sourceHref} target="_blank" rel="noopener noreferrer" className={`${touchTarget ? "tap-44-y inline-flex min-h-11 items-center" : ""} underline underline-offset-2`}>
          <span translate="no">Google Maps</span>
        </a>
      ) : (
        <span translate="no">Google Maps</span>
      )}
    </span>
  );
}

/** Review author/source line plus Google's required explanation of filtering. */
export function GoogleReviewAttribution({
  author,
  authorUri,
  authorPhotoUri,
  reviewGoogleMapsUri,
  reviewFlagContentUri,
  placeGoogleMapsUri,
}: {
  author?: string;
  authorUri?: string;
  authorPhotoUri?: string;
  reviewGoogleMapsUri?: string;
  reviewFlagContentUri?: string;
  placeGoogleMapsUri?: string;
}) {
  const sourceHref = safeGoogleUrl(reviewGoogleMapsUri ?? placeGoogleMapsUri);
  const avatarSrc = safeGoogleUrl(authorPhotoUri);
  return (
    <figcaption className="mt-1 flex items-start gap-2 text-xs" style={{ color: "var(--app-ink-3)" }}>
      {avatarSrc && (
        // Google requires available review-author attribution to remain with
        // the review. A native image avoids proxying or retaining the avatar.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={avatarSrc}
          alt=""
          width={24}
          height={24}
          loading="lazy"
          decoding="async"
          fetchPriority="low"
          className="mt-0.5 h-6 w-6 rounded-full object-cover"
        />
      )}
      <span className="min-w-0 space-y-0.5">
        <span className="block">
          {author ? (
            <>
              <AuthorLink author={{ display_name: author, uri: authorUri }} />{" "}·{" "}
            </>
          ) : null}
          {sourceHref ? (
            <a href={sourceHref} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
              <span translate="no">Google Maps</span> review
            </a>
          ) : (
            <><span translate="no">Google Maps</span> review</>
          )}
          {safeGoogleReportUrl(reviewFlagContentUri) ? (
            <>
              {" · "}
              <GoogleContentReportLink href={reviewFlagContentUri} label="Report review" />
            </>
          ) : null}
        </span>
        <span className="block text-xs leading-snug">{GOOGLE_REVIEW_SELECTION_DISCLOSURE}</span>
      </span>
    </figcaption>
  );
}

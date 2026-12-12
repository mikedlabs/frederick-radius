import type { Metadata } from "next";
import { PLATFORM_BRAND } from "@/lib/platform-brand";

const DEFAULT_SOCIAL_IMAGE = "/api/og";

export type SocialMetadataOptions = {
  title: string;
  description: string;
  url?: string;
  /** Pass null when the route provides its own file-based opengraph-image/twitter-image. */
  image?: string | null;
  imageAlt?: string;
  type?: "website" | "article";
};

/**
 * Build synchronized OpenGraph and Twitter Card metadata for a route.
 * Next.js shallow-merges top-level metadata keys, so pages that define
 * `openGraph` without `twitter` otherwise inherit stale root Twitter tags
 * and drop `siteName`/`locale`.
 */
export function socialMetadata({
  title,
  description,
  url,
  image = DEFAULT_SOCIAL_IMAGE,
  imageAlt,
  type = "website",
}: SocialMetadataOptions): Pick<Metadata, "openGraph" | "twitter"> {
  const ogImages =
    image === null
      ? undefined
      : [
          {
            url: image,
            width: 1200,
            height: 630,
            ...(imageAlt ? { alt: imageAlt } : {}),
          },
        ];

  const twitterImages =
    image === null
      ? undefined
      : [imageAlt ? { url: image, alt: imageAlt } : image];

  return {
    openGraph: {
      type,
      locale: "en_US",
      siteName: PLATFORM_BRAND.name,
      ...(url ? { url } : {}),
      title,
      description,
      ...(ogImages ? { images: ogImages } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      ...(twitterImages ? { images: twitterImages } : {}),
    },
  };
}

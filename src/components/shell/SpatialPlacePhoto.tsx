"use client";

import { useState, type ReactNode, type SyntheticEvent } from "react";
import { CategoryShapeGlyph } from "@/components/place/CategoryBadge";
import PhotoCreditLine from "@/components/place/PhotoCreditLine";
import { categoryVisualForSlug } from "@/lib/category-visuals";
import { curatedPhotoCredit } from "@/lib/curated-photo-source";
import { curatedPhotoUrl, getLandmarkPhoto } from "@/lib/integrations/wikimedia";
import { getOwnedPlacePhoto } from "@/lib/owned-place-photos";

function mapPhoto(slug: string | undefined, width: number, bundledOnly: boolean) {
  if (!slug) return null;
  const owned = getOwnedPlacePhoto(slug);
  if (owned) return { ...owned, credit: null };
  const curated = getLandmarkPhoto(slug);
  if (!curated || (bundledOnly && !curated.localSrc)) return null;
  return {
    kind: "curated" as const, src: curatedPhotoUrl(curated, width), alt: curated.alt,
    objectPosition: curated.objectPosition, credit: curatedPhotoCredit(curated),
  };
}

export function useSpatialPlacePhoto(slug: string | undefined, width: number, bundledOnly = false) {
  const [result, setResult] = useState<{ src: string; loaded: boolean } | null>(null);
  const photo = mapPhoto(slug, width, bundledOnly);
  if (!photo || (result?.src === photo.src && !result.loaded)) return null;
  return {
    ...photo,
    loaded: result?.src === photo.src && result.loaded,
    onLoad: (event: SyntheticEvent<HTMLImageElement>) => {
      const { naturalWidth, naturalHeight } = event.currentTarget;
      setResult({ src: photo.src, loaded: naturalWidth > 1 && naturalHeight > 1 });
    },
    onError: () => setResult({ src: photo.src, loaded: false }),
  };
}

export function SpatialPhotoGlyph({ category, size }: { category: string; size: number }) {
  const family = categoryVisualForSlug(category);
  return (
    <span aria-hidden className="flex shrink-0 items-center justify-center rounded-[var(--app-radius-md)] border"
      style={{ width: size, height: size, borderColor: "var(--app-border)", background: family.tintVar }}>
      <CategoryShapeGlyph familyId={family.id} size="md" />
    </span>
  );
}

/** The selection button and the photo credit can be used independently. Cluster
 * rows introduce only bundled files. A missing photo leaves the row selectable. */
export function SpatialPhotoRow({ slug, name, category, cluster = false, bundledOnly = false, children }: {
  slug: string;
  name: string;
  category: string;
  cluster?: boolean;
  bundledOnly?: boolean;
  children: (thumbnail: ReactNode) => ReactNode;
}) {
  const photo = useSpatialPlacePhoto(slug, 200, cluster || bundledOnly);
  const size = cluster ? 40 : 48;
  const thumb = photo ? (
    <span className="relative shrink-0" style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={photo.src} src={photo.src} alt="" loading="lazy" width={size} height={size} onLoad={photo.onLoad} onError={photo.onError}
        className="h-full w-full rounded-[var(--app-radius-md)] border object-cover"
        style={{ borderColor: "var(--app-border)", objectPosition: photo.objectPosition }} />
      {!cluster && (
        <span className="absolute -bottom-[4px] -right-[4px] inline-flex rounded-full p-[2px]" style={{ background: "var(--app-bg-elevated-solid)" }}>
          <CategoryShapeGlyph familyId={categoryVisualForSlug(category).id} size="xs" showIcon={false} />
        </span>
      )}
    </span>
  ) : cluster ? null : <SpatialPhotoGlyph category={category} size={size} />;

  return (
    <li>
      {children(thumb)}
      {photo?.loaded && photo.kind === "owned" && photo.referenceContext && (
        <span className="block px-2 text-xs text-[var(--app-ink-3)]" data-place-photo-reference-context>
          Reference photo · Appearance unverified
        </span>
      )}
      {photo?.loaded && photo.credit && (
        <details data-spatial-row-credit className="px-2 text-xs text-[var(--app-ink-2)]">
          <summary className="min-h-11 cursor-pointer content-center"
            aria-label={`Photo credit for ${name}: ${photo.credit.author}, ${photo.credit.license}`}>
            {photo.credit.author} · {photo.credit.license}
          </summary>
          <PhotoCreditLine credit={photo.credit} />
        </details>
      )}
    </li>
  );
}

"use client";

import {
  Building2,
  Coffee,
  Palette,
  ShoppingBag,
  Trees,
  Utensils,
  Wine,
} from "lucide-react";
import {
  CATEGORY_FAMILY_BY_ID,
  categoryVisualForSlug,
  type CategoryFamilyId,
  type CategoryShape,
} from "@/lib/category-visuals";

const FAMILY_ICON = {
  Utensils,
  Coffee,
  Wine,
  Trees,
  Palette,
  ShoppingBag,
  Building2,
} as const;

function ShapeBackdrop({ shape, fill }: { shape: CategoryShape; fill: string }) {
  switch (shape) {
    case "circle":
      return <circle cx="12" cy="12" r="11" fill={fill} />;
    case "rounded-square":
      return <rect x="1.5" y="1.5" width="21" height="21" rx="5.5" fill={fill} />;
    case "diamond":
      return <polygon points="12,1 23,12 12,23 1,12" fill={fill} />;
    case "triangle":
      return <path d="M12 1.6 L22.6 20.6 Q23.2 21.8 21.8 21.8 L2.2 21.8 Q0.8 21.8 1.4 20.6 Z" fill={fill} />;
    case "hexagon":
      return <polygon points="12,1 21.6,6.5 21.6,17.5 12,23 2.4,17.5 2.4,6.5" fill={fill} />;
    case "square":
      return <rect x="2" y="2" width="20" height="20" rx="2" fill={fill} />;
    case "octagon":
      return <polygon points="7.5,1.5 16.5,1.5 22.5,7.5 22.5,16.5 16.5,22.5 7.5,22.5 1.5,16.5 1.5,7.5" fill={fill} />;
  }
}

/**
 * Unified category glyph combining the family's exact geometric silhouette,
 * color token (`var(--cat-*)`), and crisp white vector icon. Mirrors the
 * WebGL map marker sprites 1:1 across filters, legends, lists, and headers.
 */
export function CategoryShapeGlyph({
  slug,
  familyId,
  size = "md",
  showIcon = true,
  className = "",
}: {
  slug?: string;
  familyId?: CategoryFamilyId;
  size?: "xs" | "sm" | "md" | "lg";
  showIcon?: boolean;
  className?: string;
}) {
  const family = familyId ? CATEGORY_FAMILY_BY_ID[familyId] : categoryVisualForSlug(slug);
  const Icon = FAMILY_ICON[family.icon];
  const px = size === "xs" ? 12 : size === "sm" ? 18 : size === "lg" ? 32 : 24;
  const iconPx = size === "xs" ? 0 : size === "sm" ? 10 : size === "lg" ? 16 : 12;

  return (
    <span
      aria-hidden
      data-category-family={family.id}
      data-category-shape={family.shape}
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`.trim()}
      style={{ width: px, height: px }}
    >
      <svg viewBox="0 0 24 24" width={px} height={px} className="block h-full w-full">
        <ShapeBackdrop shape={family.shape} fill={family.fillVar} />
      </svg>
      {showIcon && iconPx > 0 && (
        <Icon
          aria-hidden
          className="pointer-events-none absolute"
          style={{
            width: iconPx,
            height: iconPx,
            color: "var(--app-on-brand)",
            transform: family.shape === "triangle" ? "translateY(2px)" : undefined,
          }}
          strokeWidth={2.25}
        />
      )}
    </span>
  );
}

/**
 * Compact category badge pairing the exact family shape+icon with its label
 * in a contrast-verified family text token (`var(--cat-*-text)`).
 */
export function CategoryBadge({
  slug,
  label,
  size = "sm",
  className = "",
}: {
  slug: string;
  label?: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const family = categoryVisualForSlug(slug);
  return (
    <span
      data-category-badge={family.id}
      className={`inline-flex items-center gap-1.5 rounded-full border font-semibold ${
        size === "md" ? "px-2.5 py-1 text-[12px]" : "px-2 py-0.5 text-[11px]"
      } ${className}`.trim()}
      style={{
        background: family.tintVar,
        borderColor: "var(--app-border)",
        color: family.textVar,
      }}
    >
      <CategoryShapeGlyph familyId={family.id} size={size === "md" ? "sm" : "xs"} showIcon={size === "md"} />
      <span className="truncate">{label ?? family.label}</span>
    </span>
  );
}

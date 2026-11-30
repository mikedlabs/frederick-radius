import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import RippleMark from "@/components/brand/RippleMark";
import { BRAND, RIPPLE_GEOMETRY, rippleDetailForSize } from "./brand";

function luminance(hex: string): number {
  const channels = hex
    .slice(1)
    .match(/../g)!
    .map((part) => Number.parseInt(part, 16) / 255)
    .map((channel) =>
      channel <= 0.03928
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4,
    );
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(foreground: string, background: string): number {
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe("Frederick Radius brand contract", () => {
  it("keeps the public promise and system name canonical", () => {
    expect(BRAND.tagline).toBe("Frederick County starts where you are.");
    expect(BRAND.system).toBe("Frederick Radius Brand System");
  });

  it("keeps the owner-approved Design System 2.0 release identity and compatibility keys", () => {
    expect(BRAND.version).toBe("2.0");
    expect(BRAND.colors.cream).toBe("#FFFFFF");
    expect(BRAND.colors.ink).toBe("#22221F");
    expect(BRAND.colors.brick).toBe("#C34335");
    expect(BRAND.colors.paperDeep).toBe("#F4F4F3");
    expect(BRAND.colors.darkCanvas).toBe("#090A0C");
    expect(BRAND.colors.darkSurface).toBe("#111317");
    expect(BRAND.colors.daylightCanvas).toBe("#F6F5F1");
    expect(BRAND.colors.signalVermilion).toBe("#FF4F17");
    expect(BRAND.colors.instrumentAmber).toBe("#F59E0B");
  });

  it("keeps brand text colors readable on White", () => {
    expect(contrast(BRAND.colors.ink, BRAND.colors.cream)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(BRAND.colors.brick, BRAND.colors.cream)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(BRAND.colors.forest, BRAND.colors.cream)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(BRAND.colors.creek, BRAND.colors.cream)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(BRAND.colors.plum, BRAND.colors.cream)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(BRAND.colors.mutedInk, BRAND.colors.cream)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps functional boundaries and Amber usage accessible", () => {
    expect(contrast(BRAND.colors.controlBorder, BRAND.colors.cream)).toBeGreaterThanOrEqual(3);
    expect(contrast(BRAND.colors.cream, BRAND.colors.forest)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(BRAND.colors.ink, BRAND.colors.amber)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(BRAND.colors.functionalAmber, BRAND.colors.cream)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps light text and filled primary actions readable on actual surfaces", () => {
    for (const background of [BRAND.colors.cream, BRAND.colors.surface, BRAND.colors.paperDeep]) {
      for (const foreground of [BRAND.colors.ink, BRAND.colors.mutedInk, BRAND.colors.brick]) {
        expect(contrast(foreground, background), `${foreground} on ${background}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(BRAND.colors.controlBorder, background)).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(BRAND.colors.surface, BRAND.colors.brick)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(BRAND.colors.cream, BRAND.colors.brick)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps dark body text, secondary text, links, and controls readable on both grounds", () => {
    for (const background of [BRAND.colors.darkCanvas, BRAND.colors.darkSurface]) {
      for (const foreground of [BRAND.colors.darkInk, BRAND.colors.darkMutedInk, BRAND.colors.darkLink]) {
        expect(contrast(foreground, background), `${foreground} on ${background}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(BRAND.colors.darkControlBorder, background)).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(BRAND.colors.darkCanvas, BRAND.colors.darkLink)).toBeGreaterThanOrEqual(4.5);
  });

  it("distinguishes device product typography from installed export typography", () => {
    expect(BRAND.type.product).toBe("System sans");
    expect(BRAND.type.productStack).toContain("-apple-system");
    expect(BRAND.type.productStack).not.toContain(BRAND.type.text);
    expect(BRAND.type.text).toBe("Public Sans");
    expect(BRAND.type.display).toBe("Libre Caslon Display");
  });

  it("selects the correct optical Ripple detail", () => {
    expect(rippleDetailForSize(16)).toBe("favicon");
    expect(rippleDetailForSize(24)).toBe("compact");
    expect(rippleDetailForSize(47)).toBe("compact");
    expect(rippleDetailForSize(48)).toBe("full");
  });

  it("keeps production Ripple marks solid", () => {
    expect(RIPPLE_GEOMETRY.full.opacities.every((opacity) => opacity === 1)).toBe(true);
    expect(RIPPLE_GEOMETRY.compact.opacities.every((opacity) => opacity === 1)).toBe(true);
    expect(RIPPLE_GEOMETRY.favicon.opacities).toEqual([1]);
  });

  it("keeps every optical Ripple frame vertically balanced", () => {
    for (const [detail, geometry] of Object.entries({
      full: RIPPLE_GEOMETRY.full,
      compact: RIPPLE_GEOMETRY.compact,
      favicon: RIPPLE_GEOMETRY.favicon,
    })) {
      const outerRadius = Math.max(
        ...geometry.paths.map((path) => Number(path.match(/A\s+(\d+(?:\.\d+)?)/)?.[1])),
      );
      const top = geometry.baseline - outerRadius - geometry.strokeWidth / 2 + geometry.opticalOffsetY;
      const bottom = Math.max(
        geometry.baseline + geometry.strokeWidth / 2,
        geometry.baseline + geometry.dotRadius,
      ) + geometry.opticalOffsetY;

      expect((top + bottom) / 2, detail).toBeCloseTo(50, 0);
    }
  });

  it("keeps tile previews on the same scale as launcher artwork", () => {
    const markup = renderToStaticMarkup(
      createElement(RippleMark, { size: 44, tile: true, detail: "full" }),
    );
    expect(markup).toContain(
      `transform="translate(14 14) scale(.72) translate(0 ${RIPPLE_GEOMETRY.full.opticalOffsetY})"`,
    );
  });
});

import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { PAPER_CREAM_BLUR } from "./blur-placeholder";
import { venuePreview } from "./venue-preview";
import previews from "./venue-previews.json";
import { OWNED_PLACE_PHOTOS } from "./owned-place-photos";
import { LANDMARK_PHOTOS } from "./integrations/wikimedia";

describe("fast local venue previews", () => {
  it("matches every preview to the exact approved path and decodes only tiny images", async () => {
    const paths = new Set([
      ...Object.values(OWNED_PLACE_PHOTOS).map(photo => photo.src),
      ...Object.values(LANDMARK_PHOTOS).flatMap(photo => photo.verified && photo.licenseUrl && photo.localSrc ? [photo.localSrc] : []),
    ]);
    expect(Object.keys(previews).sort()).toEqual([...paths].sort());
    const sizes = await Promise.all([...paths].map(async src => {
      const data = venuePreview(src);
      expect(data.startsWith("data:image/webp;base64,")).toBe(true);
      const bytes = Buffer.from(data.split(",")[1], "base64");
      const { info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
      expect(Math.max(info.width, info.height)).toBeLessThanOrEqual(10);
      return bytes.length;
    }));
    expect(Math.max(...sizes)).toBeLessThanOrEqual(180);
  });

  it.each(["/api/place-photo?name=x", "https://example.org/baker-park-detail.jpg", "/images/places/baker-park-detail.jpg?alt=1", "__proto__", "constructor"])("keeps the neutral loading state for %s", src => {
    expect(venuePreview(src)).toBe(PAPER_CREAM_BLUR);
  });
});

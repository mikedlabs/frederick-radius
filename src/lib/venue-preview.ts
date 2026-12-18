import previews from "./venue-previews.json";
import { PAPER_CREAM_BLUR } from "./blur-placeholder";

/** Only an exact local path can select an image. A publisher image or proxy
 * must never inherit the preview of a different photo, even of the same place. */
export function venuePreview(src: string): string {
  return Object.hasOwn(previews, src)
    ? "data:image/webp;base64," + previews[src as keyof typeof previews]
    : PAPER_CREAM_BLUR;
}

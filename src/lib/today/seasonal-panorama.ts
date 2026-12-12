import { easternParts } from "@/lib/tz";

// Decorative Frederick archive images. None describe current conditions.
const scenes = {
  winter: ["005", "WINTER NEW 9", "WINTER BOATS", "PG134 Replacement", "WINTER 3"],
  spring: ["SPRING NEW 1", "aerial-view-of-town", "016", "city-skyline-at-sunset", "Frederick Night"],
  summer: ["SUMMER CARROL CREEK", "SUMMER STREETS", "SUMMER NEW 9", "083", "098"],
  fall: ["028", "FALL COLORS", "027", "039", "058"],
} as const;

export function seasonalPanorama(date: Date, frame: 0 | 1 | 2 | 3 | 4 = 2): string {
  const { month } = easternParts(date);
  const season = month < 3 || month === 12 ? "winter" : month < 6 ? "spring" : month < 9 ? "summer" : "fall";
  return "/images/seasons/" + season + "/" + scenes[season][frame] + ".jpg";
}

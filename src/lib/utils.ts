import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Tailwind Merge otherwise treats text-body, text-meta, etc. as colors,
// dropping the actual foreground when a component supplies both.
export const appTypeSteps = [
  "caption", "meta", "meta-lg", "small", "body", "body-lg", "title-sm", "row-title",
  "lead", "title", "heading", "headline", "display", "reading",
] as const;
const twMerge = extendTailwindMerge({
  extend: { classGroups: { "font-size": [{ text: [...appTypeSteps] }] } },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

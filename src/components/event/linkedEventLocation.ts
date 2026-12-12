import { isResolvableEventSlug } from "@/lib/events/resolvable-event-slug";

const MAP_FRAGMENT = "#events-map";
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

function isOccurrence(value: string): boolean {
  const [slug, start, extra] = value.split("@@");
  return !extra && typeof start === "string" && isResolvableEventSlug(slug) &&
    DATE_TIME.test(start) && Number.isFinite(Date.parse(start)) && value === `${slug}@@${start}`;
}

/** A public map destination can carry an occurrence. Search text stays in the document. */
export function linkedEventReturnTo(path: string, id: string): string {
  const board = path.split("#", 1)[0];
  return board + MAP_FRAGMENT + (isOccurrence(id) ? `=${encodeURIComponent(id)}` : "");
}

export function readLinkedEventMap(hash: string): { selectedId: string | null } | null {
  if (hash === MAP_FRAGMENT) return { selectedId: null };
  if (!hash.startsWith(MAP_FRAGMENT + "=")) return null;
  let value: string;
  try {
    value = decodeURIComponent(hash.slice(MAP_FRAGMENT.length + 1));
  } catch {
    return { selectedId: null };
  }
  return { selectedId: isOccurrence(value) ? value : null };
}

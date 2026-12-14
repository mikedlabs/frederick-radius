import type { LngLat } from "@/lib/geo";

// The only coordinates we send on a tap are public, fixed locations.
// Maps asks for the other end of the trip. Radius never needs a home address.
export function tripDirections(mode: "driving" | "walking" | "transit" | null, from?: LngLat, to?: LngLat) {
  const params = new URLSearchParams({
    api: "1",
    ...(mode && { travelmode: mode }),
    ...(from && { origin: `${from.lat},${from.lng}` }),
    ...(to && { destination: `${to.lat},${to.lng}` }),
  });
  return `https://www.google.com/maps/dir/?${params}`;
}

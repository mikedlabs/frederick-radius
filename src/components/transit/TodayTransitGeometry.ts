// The small preview uses a local tangent-plane projection centered on Frederick.
// Keep the tile renderer and positions on this same frame. Input is [lat, lng].
export const frame = { width: 810, height: 540 };

export function previewPoint(lat: number, lng: number) {
  return { x: Math.round(frame.width / 2 + (lng + 77.422) * 8580), y: Math.round(frame.height / 2 + (39.414 - lat) * 11105) };
}

export function previewPath(points: number[][]) {
  let result = "";
  let previous = "";
  for (const [lat, lng] of points) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return "";
    const { x, y } = previewPoint(lat, lng);
    const token = x + "," + y;
    if (token !== previous) result += (result ? "L" : "M") + token;
    previous = token;
  }
  return result;
}

export type TransitLine = {
  id: string;
  short: string;
  color: string;
  name: string;
  path: string;
};

export function routeLink(route: string, vehicle?: string) {
  const query = new URLSearchParams({ route });
  if (vehicle) query.set("vehicle", vehicle);
  return "/transit?" + query;
}

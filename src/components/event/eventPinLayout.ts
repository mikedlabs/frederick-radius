import type { EventPin } from "./EventsMapInner";

export type EventLocation = { key: string; pins: EventPin[] };
export type PinGroup = {
  anchor: EventLocation;
  locations: EventLocation[];
  count: number;
};

// The hit box is 48px tall and 52px wide including the multi-show badge.
// Give neighboring targets some air, also allowing for subpixel rounding.
export const PIN_SPACING = 60;
export const MAX_EVENT_ZOOM = 19;

function screenProjection(zoom: number, bearing: number) {
  const angle = bearing * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const world = 512 * 2 ** zoom;
  return ({ lng, lat }: { lng: number; lat: number }) => {
    const east = world * lng / 360;
    const north = world * Math.asinh(Math.tan(lat * Math.PI / 180)) / (2 * Math.PI);
    const x = east * cos - north * sin;
    const y = east * sin + north * cos;
    return { x, y };
  };
}

/** Mercator distances at the current bearing in CSS pixels. Panning translates every point
 * equally, so it does not change membership. Keep an actual venue as the
 * anchor, never a moving centroid that can drift into another target. */
export function layoutEventPins(locations: EventLocation[], zoom: number, selectedId: string | null, bearing = 0) {
  const project = screenProjection(zoom, bearing);
  const selected = locations.find(location => location.pins.some(pin => pin.id === selectedId));
  const order = selected ? [selected, ...locations.filter(item => item !== selected)] : locations;
  const groups: PinGroup[] = [];
  const cells = new Map<string, { x: number; y: number; group: PinGroup }>();

  for (const location of order) {
    const { x, y } = project(location.pins[0].geom);
    const col = Math.floor(x / PIN_SPACING);
    const row = Math.floor(y / PIN_SPACING);
    let closest: PinGroup | undefined;
    let best = Infinity;
    for (let i = col - 1; i <= col + 1; i++) {
      for (let j = row - 1; j <= row + 1; j++) {
        const near = cells.get(i + "," + j);
        if (!near) continue;
        const dx = Math.abs(near.x - x), dy = Math.abs(near.y - y);
        if (dx >= PIN_SPACING || dy >= PIN_SPACING) continue;
        const distance = dx * dx + dy * dy;
        if (distance < best) {
          best = distance;
          closest = near.group;
        }
      }
    }
    if (closest) {
      closest.locations.push(location);
      closest.count += location.pins.length;
    } else {
      const group = { anchor: location, locations: [location], count: location.pins.length };
      cells.set(col + "," + row, { x, y, group });
      groups.push(group);
    }
  }
  return groups;
}

/** Zoom to the group's extent. Coincident addresses stay one location
 * and use the occurrence picker, even at street scale. */
export function groupCamera(group: PinGroup, zoom: number, width: number, height: number, bearing = 0) {
  const project = screenProjection(0, bearing);
  const points = group.locations.map(location => project(location.pins[0].geom));
  const x = points.map(p => p.x), y = points.map(p => p.y);
  const left = Math.min(...x), right = Math.max(...x), top = Math.min(...y), bottom = Math.max(...y);
  const midX = (left + right) / 2, midY = (top + bottom) / 2;
  // Invert the rotation before converting the projected midpoint back to degrees.
  const angle = bearing * Math.PI / 180;
  const east = midX * Math.cos(angle) + midY * Math.sin(angle);
  const north = midY * Math.cos(angle) - midX * Math.sin(angle);
  const center: [number, number] = [east * 360 / 512, Math.atan(Math.sinh(north * 2 * Math.PI / 512)) * 180 / Math.PI];

  // The controls are on the right. In a shallow frame reduce the vertical
  // offset so even a group spanning two 60px cells has space to separate.
  const up = Math.min(26, Math.max(0, (height - 190) / 2));
  const offset: [number, number] = [-26, -up];
  const fit = Math.log2(Math.min(
    Math.max(64, width - 130) / (right - left),
    Math.max(64, height - 60 - 2 * up) / (bottom - top),
  ));
  return { center, offset, zoom: Math.min(MAX_EVENT_ZOOM, Math.max(zoom + .05, fit)) };
}

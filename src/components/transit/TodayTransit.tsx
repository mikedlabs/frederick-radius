import TRANSIT from "@/data/transit.json";
import NETWORK from "@/data/transit-network.json";
import { previewPath } from "./TodayTransitGeometry";
import TodayTransitView from "./TodayTransitView";

// Transfer only four compact projected paths, never the county GTFS bundle.
// The route numbers identify the downtown inset, not a service status or inventory.
const variants: Record<string, { points: number[][] }[]> = NETWORK.shapeVariants;
const lines = ["40", "60", "15", "20"].flatMap(short => {
  const route = TRANSIT.routes.find(r => r.short === short);
  if (!route || !/^#[0-9a-f]{6}$/i.test(route.color)) return [];
  const path = variants[route.id]?.map(v => previewPath(v.points)).join("");
  if (!path) return [];
  const { id, name, color } = route;
  return [{ id, short, name, color, path }];
});

export default function TodayTransit() {
  return <TodayTransitView lines={lines} asOf={TRANSIT.staticFeed.fetchedOn} />;
}

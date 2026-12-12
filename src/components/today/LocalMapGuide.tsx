import Link from "next/link";
import { ArrowUpRight, Bike, Building2, Footprints, Palette, Route, SquareParking } from "lucide-react";
import { OVERLAYS, type OverlayKey } from "@/lib/overlays";
import { IconTile } from "@/components/ui/Row";
import SectionHeading from "@/components/ui/SectionHeading";
import styles from "./Dashboard.module.css";

// Deep links use the existing lazy map readers. Never load a GIS service on Today.
const mapGuides = [
  { layer: "planning", title: "Development proposals", source: "City and county projects", icon: Building2 },
  { layer: "cultural-assets", title: "Murals and arts spaces", source: "City of Frederick", icon: Palette },
  { layer: "rustic-roads", title: "Rustic roads", source: "Frederick County", icon: Route },
  { layer: "bikeways", title: "Bikeways", source: "County and state routes", icon: Bike },
  { layer: "mobility", title: "City sidewalks", source: "Near the Transit Center", icon: Footprints },
  { layer: "park-and-ride", title: "Commuter lots", source: "Maryland DOT", icon: SquareParking },
] satisfies { layer: OverlayKey; title: string; source: string; icon: typeof Palette }[];

export default function LocalMapGuide() {
  const maps = mapGuides.filter(guide => OVERLAYS.some(item => item.key === guide.layer && item.ready && !item.hidden));
  if (!maps.length) return null;
  return <section id="local-maps" className={styles.localMaps} aria-label="Local map guides">
    <SectionHeading title="Frederick in maps" />
    <ul>
      {maps.map(({ layer, title, source, icon }) => <li key={layer}>
        <Link href={`/map?mode=guide&from=today&layers=${layer}`} prefetch={false}>
          <IconTile icon={icon} />
          <span>{title}<small>{source}</small></span>
          <ArrowUpRight aria-hidden size={17} />
        </Link>
      </li>)}
    </ul>
  </section>;
}

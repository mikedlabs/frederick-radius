import Link from "next/link";
import { ArrowUpRight, Bike, ChevronRight, Footprints, SquareParking, TrafficCone } from "lucide-react";
import { IconTile } from "@/components/ui/Row";
import SectionHeading from "@/components/ui/SectionHeading";
import { CURRENT_TRANSIT_STOPS } from "@/lib/transit-static";
import styles from "./TripConnections.module.css";

// Resolve the walking view against the reviewed stop, never a device fix.
// Without a station anchor the county-scale map would hide the City layer.
const station = CURRENT_TRANSIT_STOPS.find(
  (stop) => stop.id === "162847" && stop.name === "Transit Center - MARC Train Station",
);

const connections = [
  ...(station ? [{
    label: "City sidewalks",
    detail: "Near the Transit Center",
    icon: Footprints,
    href: `/map?at=${station.lat},${station.lng}&mode=guide&from=transit&layers=mobility`,
  }] : []),
  {
    label: "Park & Ride",
    detail: "MDOT commuter lots",
    icon: SquareParking,
    href: "/map?mode=guide&from=transit&layers=park-and-ride",
  },
  {
    label: "Bikeways",
    detail: "County and SHA routes",
    icon: Bike,
    href: "/map?mode=guide&from=transit&layers=bikeways",
  },
  {
    label: "Road disruptions",
    detail: "MDOT incidents and road work",
    icon: TrafficCone,
    href: "/pulse?open=traffic",
  },
];

const notices = [
  { label: "City closures", href: "https://www.cityoffrederickmd.gov/1619/Traffic" },
  { label: "County closures", href: "https://www.frederickcountymd.gov/5052/Roads-Closed" },
  { label: "Maryland CHART", href: "https://chart.maryland.gov/incidents/getincidents" },
];

export default function TripConnections() {
  return (
    <section id="connections" className={styles.connections}>
      <SectionHeading title="Getting there" />
      <ul className={styles.views}>
        {connections.map(({ label, detail, icon, href }) => (
          <li key={href}>
            <Link className={styles.view} href={href} prefetch={false}>
              <IconTile icon={icon} />
              <span className={styles.copy}>
                <span className="sr-only">{href.startsWith("/pulse") ? "Open traffic details. " : "Open map. "}</span>
                <span className={styles.label}>{label}</span>
                <span className={styles.detail}>{detail}</span>
              </span>
              <ChevronRight className={styles.arrow} size={16} aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      <nav className={styles.notices} aria-label="Official road and sidewalk notices">
        {notices.map(({ label, href }) => (
          <a key={href} href={href} target="_blank" rel="noopener noreferrer">
            {label}
            <ArrowUpRight size={14} aria-hidden />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ))}
      </nav>
    </section>
  );
}

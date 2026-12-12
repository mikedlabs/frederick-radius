"use client";

import Link from "next/link";
import { ArrowUpRight, BusFront, ArrowRight } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { currentTransitVehicles, useLiveVehicles } from "./useLiveVehicles";
import { frame, previewPoint, routeLink, type TransitLine } from "./TodayTransitGeometry";
import styles from "./TodayTransit.module.css";

function busStyle(line: TransitLine) {
  return { "--route": line.color } as CSSProperties;
}

function Vehicles({ lines, width, height }: { lines: TransitLine[]; width: number; height: number }) {
  const snapshot = useLiveVehicles();
  const [clock, setClock] = useState(0);
  useEffect(() => {
    const update = () => setClock(Date.now());
    update();
    const timer = window.setInterval(update, 3000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  const scale = Math.max(width / frame.width, height / frame.height);
  const positions: { left: number; top: number }[] = [];
  const markers = currentTransitVehicles(snapshot, clock).flatMap(bus => {
    const line = lines.find(item => item.id === bus.routeId);
    if (!line) return [];
    const { x, y } = previewPoint(bus.lat, bus.lng);
    const left = width / 2 + (x - frame.width / 2) * scale;
    const top = height / 2 + (y - frame.height / 2) * scale;
    if (left < 24 || left > width - 24 || top < 24 || top > height - 46 ||
      positions.some(p => Math.abs(p.left - left) < 51 && Math.abs(p.top - top) < 45)) return [];
    positions.push({ left, top });
    return [<Link key={bus.vehicleId} className={styles.bus} prefetch={false} href={routeLink(line.id, bus.vehicleId)}
      style={{ ...busStyle(line), left, top }} aria-label={`Follow bus ${bus.vehicleId} on route ${line.short}`}>
      <span><BusFront size={13} aria-hidden />{line.short}</span>
    </Link>];
  });
  const status = !snapshot.loaded ? "Routes" : !snapshot.available ? "GPS unavailable"
    : snapshot.stale ? "GPS delayed" : markers.length ? "Live GPS" : "Route map";
  return <><span className={styles.status} data-live={Boolean(markers.length)}>{status}</span>{markers}</>;
}

export default function TodayTransitView({ lines, asOf }: { lines: TransitLine[]; asOf: string }) {
  const viewport = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = viewport.current;
    if (!element || !window.IntersectionObserver || !window.ResizeObserver) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    const resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    resize.observe(element);
    observer.observe(element);
    return () => {
      resize.disconnect();
      observer.disconnect();
    };
  }, []);
  return <section aria-labelledby="today-transit-title" className={styles.panel}>
    <div className={styles.top}>
      <h2 id="today-transit-title"><Link href="/transit" prefetch={false}>Transit <ArrowUpRight size={18} aria-hidden /></Link></h2>
      <Link href="/transit#connections" className={styles.connections} prefetch={false}>Getting there</Link>
    </div>
    <div ref={viewport} className={styles.map}>
      <Link href="/transit" prefetch={false} aria-label={`Open the Frederick bus map. Routes from ${asOf}.`} className={styles.base}>
        <svg viewBox={`0 0 ${frame.width} ${frame.height}`} preserveAspectRatio="xMidYMid slice" aria-hidden focusable="false">
          <image href="/images/frederick-streets.webp" width={frame.width} height={frame.height} />
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            {lines.map(line => <g key={line.id} style={busStyle(line)}>
              <path d={line.path} stroke="var(--app-media-ink)" strokeWidth={8}/>
              <path d={line.path} className={styles.track} strokeWidth={4.5}/>
            </g>)}
          </g>
          <g textAnchor="middle" stroke="var(--app-media-ink)" strokeWidth="5" paintOrder="stroke" fill="var(--app-paper)" fontSize={21}>
            <text x="460" y="222" fontSize={29} fontWeight={600}>Frederick</text>
            <text x="205" y="202">Golden Mile</text>
            <text x="333" y="139">Hood College</text>
            <text x="202" y="350">Hillcrest</text>
          </g>
        </svg>
      </Link>
      {visible && size.width > 0 && <Vehicles lines={lines} {...size} />}
      <a className={styles.credit} href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">Protomaps · © OpenStreetMap</a>
    </div>
    <div className={styles.bottom}>
      <div className={styles.lines}>
        {lines.map(line => <Link key={line.id} prefetch={false} href={routeLink(line.id)} aria-label={`View ${line.name}`} style={busStyle(line)}>
          <span>{line.short}</span>
        </Link>)}
      </div>
      <Link href="/transit" className={styles.all} prefetch={false}>All routes <ArrowRight size={15} aria-hidden /></Link>
    </div>
  </section>;
}

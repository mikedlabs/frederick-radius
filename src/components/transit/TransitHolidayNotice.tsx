"use client";

import { useSyncExternalStore } from "react";
import {
  MARC_HOLIDAY_URL,
  transitBulletinForDisplay,
} from "@/lib/transit-service-calendar";
import styles from "./TransitHolidayNotice.module.css";
import { easternDayKey, easternParts, easternWallToUtcISO } from "@/lib/tz";

function getDay() {
  return easternDayKey(new Date());
}

function subscribeToDayChange(update: () => void) {
  let timer: number;
  function refresh() {
    window.clearTimeout(timer);
    update();
    if (getDay() > "2027-01-01") return;
    const { year, month, day } = easternParts(new Date());
    const midnight = Date.parse(easternWallToUtcISO(year, month, day + 1, 0, 0));
    timer = window.setTimeout(refresh, midnight - Date.now());
  }
  refresh();
  document.addEventListener("visibilitychange", refresh);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", refresh);
  };
}

export default function TransitHolidayNotice({ now }: { now: Date }) {
  const day = useSyncExternalStore(subscribeToDayChange, getDay, () => easternDayKey(now));
  const bulletin = transitBulletinForDisplay(day);
  if (!bulletin) return null;

  if (bulletin.period === "winter-holidays") {
    const showChristmas = day <= "2026-12-25";
    const showNewYearsEve = day >= "2026-12-26" && day <= "2026-12-31";
    const title = showChristmas ? "Christmas holiday transit schedules" : "New Year's holiday transit schedules";
    return (
      <aside aria-label={title} className={styles.notice}>
        <h2 className={styles.heading}>{title}</h2>
        <table className={styles.schedule} aria-label="Holiday service by operator and date">
          <thead>
            <tr>
              <th scope="col">{showChristmas ? "December 2026" : "Dec 2026 / Jan 2027"}</th>
              <th scope="col">County Transit</th>
              <th scope="col">MARC Brunswick</th>
            </tr>
          </thead>
          <tbody>
            {showChristmas && (
              <>
                <tr>
                  <th scope="row">Thu Dec 24</th>
                  <td>County holiday. Meet the MARC does not operate; check TransIT bulletins.</td>
                  <td>Reduced R schedule (no Meet the MARC)</td>
                </tr>
                <tr>
                  <th scope="row">Fri Dec 25</th>
                  <td className={styles.cancelled}>No service</td>
                  <td className={styles.cancelled}>No service</td>
                </tr>
              </>
            )}
            {showNewYearsEve && (
              <tr>
                <th scope="row">Thu Dec 31</th>
                <td>Meet the MARC operates for Train 875; check TransIT bulletins.</td>
                <td>Reduced R schedule (Meet the MARC runs)</td>
              </tr>
            )}
            {!showChristmas && (
              <tr>
                <th scope="row">Fri Jan 1</th>
                <td className={styles.cancelled}>No service</td>
                <td className={styles.cancelled}>No service</td>
              </tr>
            )}
          </tbody>
        </table>
        <details className={styles.detail}>
          <summary>Bulletin details and sources</summary>
          {bulletin.county.map((line) => <p key={line}>{line}</p>)}
          {bulletin.rail && <p>{bulletin.rail}</p>}
          <div className={styles.sources}>
            <a href={bulletin.sourceUrl}>County transit rider bulletins</a>
            <a href={MARC_HOLIDAY_URL}>MARC holiday schedule</a>
          </div>
        </details>
      </aside>
    );
  }

  return (
    <aside aria-label="Thanksgiving transit schedules" className={styles.notice}>
      <h2 className={styles.heading}>Thanksgiving transit schedules</h2>
      <table className={styles.schedule} aria-label="Holiday service by operator and date">
        <thead><tr>
          <th scope="col">November 2026</th><th scope="col">County Transit</th>
          {bulletin.rail && <th scope="col">MARC Brunswick</th>}
        </tr></thead>
        <tbody>
          {bulletin.rail && <tr>
            <th scope="row">
              <span className={styles.dayStack}>
                <span>Thu 26</span>
                <span>Fri 27</span>
              </span>
            </th>
            <td className={styles.cancelled}>All service cancelled</td>
            <td className={styles.cancelled}>No service</td>
          </tr>}
          <tr>
            <th scope="row">Sat 28</th>
            <td><strong>Connector</strong><br />7:15 a.m. to 7 p.m.<br /><strong>Shuttles</strong><br />Regular Saturday schedules</td>
            {bulletin.rail && <td><a href={MARC_HOLIDAY_URL} className={styles.railLink}>Check MARC schedule</a></td>}
          </tr>
        </tbody>
      </table>
      <details className={styles.detail}>
        <summary>Bulletin details and sources</summary>
        {bulletin.county.map((line) => <p key={line}>{line}</p>)}
        {bulletin.rail && <p>{bulletin.rail}</p>}
        <div className={styles.sources}>
          <a href={bulletin.sourceUrl}>County transit bulletin (PDF)</a>
          {bulletin.rail && <a href={MARC_HOLIDAY_URL}>MARC holiday schedule</a>}
        </div>
      </details>
    </aside>
  );
}

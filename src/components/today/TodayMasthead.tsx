import type { ReactNode } from "react";
import styles from "./Dashboard.module.css";

/** The heading is immediate; only the supplied factual weather read may suspend. */
export default function TodayMasthead({ title, shortTitle, dateline, weather, photo, area }: {
  title: string;
  shortTitle?: string;
  dateline?: string;
  weather: ReactNode;
  photo?: ReactNode;
  area?: ReactNode;
}) {
  return (
    <header data-today-masthead className={`scroll-masthead ${styles.masthead}`}>
      <div className={styles.scene}>
        {photo}
        {dateline && (
          <p className={styles.date}>
            <span className="sr-only">Frederick County · </span>
            <span data-today-dateline>{dateline}</span>
          </p>
        )}
        <div className={styles.heading}>
          {area ?? <h1 aria-label={shortTitle ? title : undefined} className={styles.title}>{shortTitle ?? title}</h1>}
        </div>
      </div>
      <section data-today-weather className={styles.weather}>
        {weather}
      </section>
    </header>
  );
}

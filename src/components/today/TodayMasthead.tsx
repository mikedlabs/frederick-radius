import type { ReactNode } from "react";
import styles from "./Dashboard.module.css";

/** The heading is immediate; only the supplied factual weather read may suspend. */
export default function TodayMasthead({ title, shortTitle, dateline, compactDate, weather, photo, area, actions }: {
  title: string;
  shortTitle?: string;
  dateline?: string;
  compactDate?: string;
  weather: ReactNode;
  photo?: ReactNode;
  actions?: ReactNode;
  area?: ReactNode;
}) {
  return (
    <header data-today-masthead className={`scroll-masthead ${styles.masthead}`}>
      <div className={styles.context}>
        <div className={styles.heading}>
          {area ?? <h1 aria-label={shortTitle ? title : undefined} className={styles.title}>{shortTitle ?? title}</h1>}
        </div>
        {dateline && (
          <p className={styles.date}>
            <span className="sr-only">Frederick County · </span>
            <span data-today-dateline>
              <span className={compactDate ? styles.fullDate : undefined}>{dateline}</span>
              {compactDate && <span className={styles.compactDate}>{compactDate}</span>}
            </span>
          </p>
        )}
      </div>
      {photo}
      {actions}
      <section data-today-weather className={styles.weather}>
        {weather}
      </section>
    </header>
  );
}

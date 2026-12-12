import type { ReactNode } from "react";
import { CalendarDays } from "lucide-react";
import styles from "./Dashboard.module.css";

/** The heading is immediate; only the supplied factual weather read may suspend. */
export default function TodayMasthead({ title, shortTitle, dateline, weather, photo, phase, controls }: {
  title: string;
  shortTitle?: string;
  dateline?: string;
  weather: ReactNode;
  photo?: ReactNode;
  phase?: ReactNode;
  controls?: ReactNode;
}) {
  return (
    <header data-today-masthead className={`scroll-masthead ${styles.masthead}`}>
      <div className={styles.scene}>
        {photo}
        {dateline && <p data-today-dateline className={styles.date}><CalendarDays size={15} aria-hidden /><span><span className="sr-only">Frederick County · </span>{dateline}</span></p>}
        <div className={styles.heading}>
          <h1 aria-label={shortTitle ? title : undefined} className={styles.title}>{shortTitle ?? title}</h1>
          {phase}
        </div>
        <section data-today-weather className={styles.weather}>
          {weather}
        </section>
      </div>
      {controls}
    </header>
  );
}

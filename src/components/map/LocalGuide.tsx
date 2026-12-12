"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowUpRight, ChevronRight, Search } from "lucide-react";
import { OVERLAYS, type OverlayDef } from "@/lib/overlays";
import { isGuideKey, loadGuide, type GuideData, type GuideKey } from "./guideRecords";
import GuideCanvas from "./GuideCanvas";
import styles from "./LocalGuide.module.css";

export default function LocalGuide() {
  const params = useSearchParams();
  const key = params.get("layers");
  const definition = OVERLAYS.find(item => item.key === key && item.ready && !item.hidden);
  const from = params.get("from");
  const [href, label] = from === "transit" ? ["/transit#connections", "Transit"]
    : from === "today" ? ["/today#local-maps", "Today"] : ["/map", "Map"];
  if (!definition || !isGuideKey(key)) {
    return <div className={styles.fallback}><p role="status">This map guide is unavailable.</p>
      <Link prefetch={false} href={href}>Back to {label}</Link></div>;
  }
  return (
    <section className={styles.guide} aria-label="Local map guide">
      <header className={styles.header}>
        <Link href={href} prefetch={false} aria-label={`Back to ${label}`}><ArrowLeft size={20} aria-hidden />{label}</Link>
        <h2>{definition.label}</h2>
      </header>
      <GuideBody key={key} layer={key} definition={definition} />
    </section>
  );
}

function GuideBody({ layer, definition }: { layer: GuideKey; definition: OverlayDef }) {
  const [result, setResult] = useState<GuideData | "error" | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(30);
  const lastPick = useRef<number | null>(null);
  const results = useRef<HTMLDivElement>(null);
  const onUnavailable = useCallback(() => setUnavailable(true), []);
  const select = useCallback((index: number) => {
    lastPick.current = index;
    setSelected(index);
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(() => {
      abort.abort();
      setResult("error");
    }, 20000);
    // Skip React's discarded initial effect before starting any request.
    queueMicrotask(() => {
      if (abort.signal.aborted) return;
      loadGuide(layer, abort.signal)
        .then(data => { if (!abort.signal.aborted) setResult(data); })
        .catch(() => { if (!abort.signal.aborted) setResult("error"); })
        .finally(() => clearTimeout(timer));
    });
    return () => { clearTimeout(timer); abort.abort(); };
  }, [layer]);

  useEffect(() => {
    if (selected !== null) {
      results.current?.querySelector<HTMLButtonElement>("[data-clear]")?.focus({ preventScroll: true });
      if (results.current) results.current.scrollTop = 0;
    } else if (lastPick.current !== null) {
      const target = results.current?.querySelector<HTMLButtonElement>(`[data-row="${lastPick.current}"]`);
      if (target) target.focus();
      else results.current?.querySelector("input")?.focus();
    }
  }, [selected]);

  const note = layer === "mobility"
    ? "Existing sidewalks and paths near the Transit Center. Check crossings and current conditions before you go."
    : definition.caveat;
  if (!result || result === "error" || !result.records.length) {
    return <div className={styles.fallback}>
      <p role="status">{!result ? "Loading records…" : result === "error" ? "These records are unavailable right now."
        : result.partial || result.stale ? "This source returned no usable records. Coverage is incomplete."
        : "This source returned no matching records."}</p>
      <p>{definition.sources}</p>
      <Link href="/map" prefetch={false}>Open the county map <ChevronRight size={17} aria-hidden /></Link>
    </div>;
  }
  const { records, data, anchor, stale, partial, checkedAt } = result;
  const current = selected === null ? null : records[selected];
  const filter = query.trim().toLowerCase();
  const matches = records.map((record, index) => ({ ...record, index })).filter(row =>
    !filter || [row.name, row.detail, row.status, row.source].some(text => text?.toLowerCase().includes(filter)));
  const checked = checkedAt && Number.isFinite(Date.parse(checkedAt))
    ? new Date(checkedAt).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })
    : null;
  return <div className={styles.body} data-list-only={unavailable}>
    {!unavailable && (
      <div className={styles.map} data-guide-map="">
        <GuideCanvas data={data} anchor={anchor} selected={selected} onPick={select} onUnavailable={onUnavailable} />
        <div className={styles.attribution}>
          <a href="https://protomaps.com" target="_blank" rel="noopener noreferrer">Protomaps</a>
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
        </div>
      </div>
    )}
    <div ref={results} className={styles.results}>
      {unavailable && <p role="status">The map is unavailable. Browse the records below.</p>}
      {(stale || partial) && <p role="status" className={styles.warning}>
        {stale && "Last known records. "}{partial && "Coverage is incomplete."}
      </p>}
      {current ? (
        <article className={styles.detail}>
          <button data-clear type="button" onClick={() => setSelected(null)}><ArrowLeft size={18} aria-hidden />All records</button>
          <h3>{current.name}</h3>
          {current.status && <strong>{current.status}</strong>}
          {current.detail && <p>{current.detail}</p>}
          {current.date && <p>{current.date}</p>}
          {current.source && <p>{current.source}</p>}
          {current.href && <a href={current.href} target="_blank" rel="noopener noreferrer">Official source <ArrowUpRight size={18} aria-hidden /></a>}
        </article>
      ) : (
        <label className={styles.search}>
          <Search size={18} aria-hidden />
          <input type="search" aria-label="Filter records" placeholder="Filter records" value={query}
            onChange={event => { setQuery(event.target.value); setLimit(30); }} />
          <span role="status">{matches.length} {matches.length === 1 ? "record" : "records"}</span>
        </label>
      )}
      {note && <p className={styles.note}>{note}</p>}
      <details className={styles.sources}>
        <summary>Source and coverage</summary>
        <p>{definition.sources}</p>
        {checked && <p>Checked {checked} ET</p>}
        {anchor && <p>The station marker shows the Transit Center.</p>}
      </details>
      {!current && <><ul>
        {matches.slice(0, limit).map(row => <li key={row.index}>
          <button data-row={row.index} type="button" onClick={() => select(row.index)}>
            <span>{row.name}{(row.status || row.detail) && <small>{row.status || row.detail}</small>}</span>
            <ChevronRight size={17} aria-hidden />
          </button>
        </li>)}
      </ul>
      {!matches.length && <button type="button" onClick={() => setQuery("")}>Clear filter</button>}
      {matches.length > limit && <button type="button" onClick={() => setLimit(limit + 30)}>Show more records</button>}</>}
    </div>
  </div>;
}

"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PlannedEvent } from "./PlannedEvent";
import { Suspense, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { getScope, parseScope, scopeLabel as areaLabel, scopeToParam, scopeTownSlug, subscribeScopeChange, type Scope } from "@/lib/scope";
import { withBrowseReturnTo } from "@/lib/browse-return";
import { ShowtimeCard } from "@/components/event/ShowtimeCard";
import { isResolvableEventSlug } from "@/lib/events/resolvable-event-slug";
import { formatEventTime } from "@/lib/format/eventTime";
import { easternDayKey } from "@/lib/tz";
import { SoldOutLabel } from "@/components/event/SoldOutLabel";
import { EventCreditLine } from "@/components/event/EventEvidence";
import { isSoldOut } from "@/lib/events/ticket-status";
import TodayHeadlineCard from "./TodayHeadlineCard";
import { EventWeekendCalendar } from "./EventWeekendCalendar";
import choiceStyles from "./TodayEventChoices.module.css";
import { parseRecoveryEventVisual, type EventCardVisual } from "@/components/event/eventVisuals";
import { createAbortDeadline } from "@/lib/promise-deadline";
import { eventDisplayTitle } from "@/lib/events/display-title";
import {
  todayEventPicksMeta,
  type TodayEvent,
  type TodayEventResponse,
} from "@/lib/today-events";

type RecoveryState =
  | { status: "loading" }
  | { status: "ready"; response: TodayEventResponse }
  | { status: "failed" };

// A client wait ceiling, independent of the archive reader's server budget.
// It covers response headers and JSON consumption, even if abort is ignored.
const RECOVERY_ATTEMPT_TIMEOUT_MS = 4_000;
const RECOVERY_RETRY_DELAY_MS = 750;

type RecoveryAttempt =
  | { status: "ready"; response: TodayEventResponse }
  | { status: "failed" }
  | { status: "stopped" };
const TODAY_EVENT_MOMENTS = new Set(["Now", "Later", "Tonight", "Today"]);
const EVENT_SLUG = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

type TodayEventFacts = Omit<TodayEvent, "visual">;

/** Older responses contain standalone picks. Only a complete, internally
 * consistent set of sibling links may replace one of those picks. */
function validShowtimes(event: Partial<TodayEvent>): boolean {
  const rows = event.showtimes;
  if (rows === undefined) return true;
  if (!Array.isArray(rows) || rows.length < 2 || event.moment === "Today") return false;
  const slugs = new Set<string>();
  const clocks = new Set<string>();
  let day: string | undefined;
  let previous = -Infinity;
  for (const row of rows) {
    if (!row || !isResolvableEventSlug(row.slug) || slugs.has(row.slug) ||
        typeof row.starts_at !== "string" || !/T.*(?:Z|[+-]\d\d:\d\d)$/.test(row.starts_at) ||
        (row.ticket_status !== undefined && row.ticket_status !== "sold_out" && row.ticket_status !== "check_tickets") ||
        (row.price !== undefined && typeof row.price !== "string") ||
        (row.endTime !== undefined && typeof row.endTime !== "string")) return false;
    const start = Date.parse(row.starts_at);
    if (!Number.isFinite(start) || start <= previous || formatEventTime(row.starts_at) !== row.time ||
        clocks.has(row.time)) return false;
    const localDay = easternDayKey(new Date(start));
    if (day && localDay !== day) return false;
    day = localDay;
    previous = start;
    slugs.add(row.slug);
    clocks.add(row.time);
  }
  const first = rows[0];
  return first.slug === event.slug && first.time === event.time && first.ticket_status === event.ticket_status;
}

function isTodayEvent(value: unknown): value is TodayEventFacts {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const event = value as Partial<TodayEvent>;
  return (
    typeof event.slug === "string" &&
    EVENT_SLUG.test(event.slug) &&
    typeof event.title === "string" &&
    event.title.trim().length > 0 &&
    (event.presenter === undefined || typeof event.presenter === "string") &&
    (event.sourceLabel === undefined || typeof event.sourceLabel === "string") &&
    (event.checkedAt == null || typeof event.checkedAt === "string") &&
    typeof event.venue === "string" &&
    typeof event.municipality === "string" &&
    typeof event.time === "string" &&
    (event.endTime === undefined || typeof event.endTime === "string") &&
    (event.price === undefined || typeof event.price === "string") &&
    typeof event.moment === "string" &&
    TODAY_EVENT_MOMENTS.has(event.moment) &&
    (typeof event.image === "string" || event.image === null) &&
    typeof event.free === "boolean" &&
    validShowtimes(event)
  );
}

// A county response must never appear under a town heading, including
// before the URL hook hydrates. Tomorrow belongs to the same selection.
function matchesTown(response: TodayEventResponse, town?: string | null): boolean {
  return !town || (
    response.events.every(event => event.municipality === town) &&
    (!response.tomorrow || response.tomorrow.municipality === town)
  );
}

function parseResponse(value: unknown): TodayEventResponse | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as { events?: unknown; partial?: unknown; tomorrow?: unknown };
  if (
    !Array.isArray(candidate.events) ||
    candidate.events.length > 12 ||
    typeof candidate.partial !== "boolean"
  ) {
    return null;
  }
  const facts = candidate.events.filter(isTodayEvent);
  if (facts.length !== candidate.events.length) return null;
  const events = facts.map((event) => {
    const { visual: optionalVisual, ...fields } = event as TodayEventFacts & { visual?: unknown };
    const visual = parseRecoveryEventVisual(optionalVisual);
    return { ...fields, ...(visual ? { visual } : {}) };
  });
  const next = candidate.tomorrow;
  const shown = new Set(events.flatMap(event => event.showtimes?.map(row => row.slug) ?? [event.slug]));
  const tomorrow = isTodayEvent(next) && next.moment !== "Now" &&
    !shown.has(next.slug) && !next.showtimes?.some(row => shown.has(row.slug))
    ? next : undefined;
  return { events, tomorrow, partial: candidate.partial };
}

/** Optional media and a separate save target never displace the actual showtime. */
export function TodayEventBriefCard({ event, visual, lead = false, nowMs }: {
  event: TodayEvent; visual: EventCardVisual | null; lead?: boolean; nowMs?: number;
}) {
  if (event.showtimes) {
    return <ShowtimeCard title={eventDisplayTitle(event)} venue={event.venue}
      showtimes={event.showtimes} credit={event} nowMs={nowMs} surface="today" visual={visual} lead={lead} />;
  }
  const soldOut = isSoldOut(event);
  const timeId = `today-choice-time-${event.slug}`;
  const facts = <div className={choiceStyles.facts}>
    <p id={timeId} className="flex flex-wrap content-start items-center gap-x-1.5 gap-y-1 text-xs font-semibold tabular-nums" style={{ color: "var(--app-link)" }}>
      {/* An older cached "Now" cannot prove a performance is still in progress. */}
      <span>{event.time}{event.endTime ? `–${event.endTime}` : ""}</span>
      {soldOut && <>{" "}<SoldOutLabel /></>}
    </p>
    <h3 id={`today-choice-${event.slug}`} className={`${lead ? "text-xl" : "text-base"} mt-1 font-semibold leading-snug tracking-tight`} style={{ color: "var(--app-ink)" }}>
      {eventDisplayTitle(event)}
    </h3>
    <p id={`today-choice-facts-${event.slug}`} className="mt-1 text-sm leading-snug" style={{ color: "var(--app-ink-2)" }}>
      {event.venue}{!soldOut && (event.free ? " · Free" : event.price ? ` · ${event.price}` : "")}
    </p>
    <EventCreditLine sourceLabel={event.sourceLabel} checkedAt={event.checkedAt} nowMs={nowMs} />
  </div>;
  // Every choice is a ruled row. The lead may carry a wide picture; a later
  // row keeps its approved picture as a small square at the right edge.
  return <TodayHeadlineCard eventSlug={event.slug} titleId={`today-choice-${event.slug}`} detailId={`${timeId} today-choice-facts-${event.slug}`} visual={visual} accent="var(--app-brand)" priority={false} actionCue={false} saveName={eventDisplayTitle(event)} layout={lead ? "headline" : "row"}>
    {facts}
  </TodayHeadlineCard>;
}

async function recoverAttempt(parentSignal: AbortSignal, requestPath: string): Promise<RecoveryAttempt> {
  const deadline = createAbortDeadline(RECOVERY_ATTEMPT_TIMEOUT_MS, parentSignal);
  let onAbort: (() => void) | undefined;
  const stopped = new Promise<RecoveryAttempt>((resolve) => {
    onAbort = () => resolve({ status: "stopped" });
    if (deadline.signal.aborted) onAbort();
    else deadline.signal.addEventListener("abort", onAbort, { once: true });
  });
  // Keep a rejection handler attached after the race settles. An abandoned
  // fetch/body must not publish a late result or an unhandled rejection.
  const request = (async (): Promise<RecoveryAttempt> => {
    if (deadline.signal.aborted) return { status: "stopped" };
    const response = await fetch(requestPath, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: deadline.signal,
    });
    if (deadline.signal.aborted) return { status: "stopped" };
    if (!response.ok) return { status: "failed" };
    const parsed = parseResponse(await response.json());
    return parsed
      ? { status: "ready", response: parsed }
      : { status: "failed" };
  })().catch((): RecoveryAttempt => ({ status: "failed" }));

  try {
    // Aborting fetch alone is not a bound when a transport or body stalls.
    return await Promise.race([request, stopped]);
  } finally {
    if (onAbort) deadline.signal.removeEventListener("abort", onAbort);
    deadline.dispose();
  }
}

function waitForRetry(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const finish = () => {
      window.clearTimeout(timeout);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timeout = window.setTimeout(finish, RECOVERY_RETRY_DELAY_MS);
    signal.addEventListener("abort", finish, { once: true });
  });
}

export function TodayEventsRecoveryView({
  response,
  failed = false,
  scopeLabel = areaLabel("county"),
  eventsHref = "/events",
  weekendFriday,
  evening = false,
}: {
  response: TodayEventResponse | null;
  failed?: boolean;
  scopeLabel?: string;
  eventsHref?: string;
  weekendFriday?: string;
  evening?: boolean;
}) {
  const next = useContext(PlannedEvent);
  const [focused, setFocused] = useState<string | null>(null);
  const events = response?.events ?? [];
  // Keep the Save button mounted while it has focus and keep alternative
  // performances available. The board link and coverage status stay stable.
  const choices = next && next !== focused
    ? events.filter(item => item.slug !== next || item.showtimes?.length)
    : events;
  const tomorrow = response?.tomorrow;
  const pending = !response && !failed;
  const healthyEmpty = response?.partial === false && events.length === 0;
  const meta = todayEventPicksMeta({
    todayPicks: choices.length,
    tonightPicks: choices.filter((event) => event.moment === "Tonight").length,
    degraded: response?.partial ?? false,
    scopeLabel,
  });

  const inPlan = choices.length === 0 && events.length > 0;
  const status = inPlan
    ? response?.partial ? "Today’s pick is in your plan. Partial calendar coverage." : "Today’s pick is in your plan."
    : healthyEmpty
    ? "There are no event picks for the rest of today."
    : response?.partial ? "Partial calendar coverage" : failed ? "Event picks are unavailable here" : "Updating today's event picks";
  const hasEvents = choices.length > 0;

  const boardHref = events.length > 0 ? `${eventsHref}${eventsHref.includes("?") ? "&" : "?"}lens=today${evening ? "&tod=evening" : ""}` : eventsHref;

  // Recovery may complete while a board action has keyboard focus.
  // Render the same anchors throughout, including while appending the picks.
  return (
    <section aria-label="Events today" data-today-event-recovery="true" data-today-event-shortlist className={choiceStyles.agenda}>
      <div className={choiceStyles.current}>
        <header data-today-section-heading="true" className={choiceStyles.sectionHeading}>
          <div className="min-w-0 flex-[1_1_9rem]">
            <h2 className={choiceStyles.recoveryHeading}>{evening ? "Tonight" : "Today"}</h2>
            {hasEvents && <span data-today-pick-count={choices.length} className={choiceStyles.count}>
              {choices.length} {choices.length === 1 ? "pick" : "picks"}{response?.partial ? " · Partial calendar" : ""}
            </span>}
            <p data-picks-pending={pending || undefined} role={hasEvents ? undefined : "status"} className={hasEvents || pending ? "sr-only" : "mt-1 text-sm leading-snug"} style={{ color: "var(--app-ink-2)" }}>
              {hasEvents ? meta : status}
            </p>
          </div>
          <Link href={boardHref} prefetch={false} aria-label={events.length > 0 ? (evening ? "All events tonight" : "All events today") : "All events on the calendar"}
            className={`tap-44-y inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-semibold ${choiceStyles.boardLink}`}
            style={{ color: "var(--app-link)" }}>
            All events<ArrowRight className="h-4 w-4" strokeWidth={2.25} aria-hidden />
          </Link>
        </header>
        {pending && <>
          <div className={choiceStyles.pending} aria-hidden />
          <p className={choiceStyles.noScript}>Partial calendar coverage. See all events.</p>
        </>}
        {choices.length > 0 && <ul className={choiceStyles.choices}>
          <li key={choices[0].slug} onFocus={() => setFocused(choices[0].slug)}
            onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(null); }}>
            <TodayEventBriefCard event={choices[0]} nowMs={response?.nowMs} visual={parseRecoveryEventVisual(choices[0].visual)} lead />
          </li>
        </ul>}
        {choices.length > 1 && <details className={choiceStyles.more}>
          <summary>{choices.length - 1} more {evening ? "tonight" : "today"}</summary>
          <ul className={choiceStyles.choices}>
            {choices.slice(1).map(event => <li key={event.slug} onFocus={() => setFocused(event.slug)}
              onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(null); }}>
              <TodayEventBriefCard event={event} nowMs={response?.nowMs} visual={parseRecoveryEventVisual(event.visual)} />
            </li>)}
          </ul>
        </details>}
      </div>
      {tomorrow && <section className={choiceStyles.tomorrow} aria-label="Tomorrow">
        <h2 className={choiceStyles.recoveryHeading}>Tomorrow</h2>
        <TodayEventBriefCard event={tomorrow} nowMs={response?.nowMs} visual={null} />
      </section>}
      {weekendFriday && <EventWeekendCalendar friday={weekendFriday} eventsHref={eventsHref} />}
    </section>
  );
}

/**
 * Use the server brief when it matches the selected scope. Otherwise ask the
 * same-origin runtime endpoint for a bounded scoped read or archive recovery. A
 * passive recovery is not an explicit visitor refresh and must not consume
 * the separate, rate-limited cache-bypass allowance.
 */
function RecoverTodayEvents({ initialResponse, town, requestPath = "/api/today/events", scopeLabel = areaLabel("county"), eventsHref = "/events", weekendFriday, evening }: {
  initialResponse?: TodayEventResponse;
  requestPath?: string;
  town?: string | null;
  scopeLabel?: string;
  eventsHref?: string;
  weekendFriday?: string;
  evening?: boolean;
}) {
  const [state, setState] = useState<RecoveryState>({ status: "loading" });

  useEffect(() => {
    if (initialResponse) return;
    const controller = new AbortController();

    async function recover() {
      try {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          if (controller.signal.aborted) return;
          const result = await recoverAttempt(controller.signal, requestPath);
          if (controller.signal.aborted) return;
          if (result.status === "failed" || (result.status === "ready" && !matchesTown(result.response, town))) {
            setState({ status: "failed" });
            return;
          }
          if (
            result.status === "ready" &&
            (result.response.events.length > 0 || result.response.tomorrow || !result.response.partial)
          ) {
            setState({ status: "ready", response: result.response });
            return;
          }
          if (attempt === 0) await waitForRetry(controller.signal);
        }
        if (!controller.signal.aborted) setState({ status: "failed" });
      } catch (error: unknown) {
        if (error instanceof Error && error.name === "AbortError") return;
        if (!controller.signal.aborted) setState({ status: "failed" });
      }
    }

    void recover();
    return () => controller.abort();
  }, [initialResponse, requestPath, town]);

  return (
    <TodayEventsRecoveryView
      response={initialResponse ?? (state.status === "ready" ? state.response : null)}
      failed={!initialResponse && state.status === "failed"}
      scopeLabel={scopeLabel}
      eventsHref={eventsHref} weekendFriday={weekendFriday} evening={evening}
    />
  );
}

type TodayEventsProps = {
  initialResponse?: TodayEventResponse;
  initialScope?: Scope;
  weekendFriday?: string;
  evening?: boolean;
};

function scopedBoardHref(scope: Scope, originalQuery = "") {
  const area = scopeToParam(scope);
  const origin = new URLSearchParams(originalQuery);
  origin.set("in", area);
  return withBrowseReturnTo(`/events?in=${area}`, `/today?${origin}#whats-on`);
}

const subscribeScope = (onChange: () => void) => subscribeScopeChange(() => onChange());
function ScopedTodayEvents({ initialResponse, initialScope = "county", weekendFriday, evening }: TodayEventsProps) {
  const stored = useSyncExternalStore(subscribeScope, getScope, () => initialScope);
  const params = useSearchParams();
  const scope = params.has("in") ? parseScope(params.get("in")) ?? "county" : stored ?? initialScope;
  const town = scopeTownSlug(scope);
  // Near me follows the county program. The handoff still carries that lens.
  return <RecoverTodayEvents key={town ?? "county"} town={town} weekendFriday={weekendFriday} evening={evening}
    requestPath={`/api/today/events?v=agenda-2${town ? `&in=${town}` : ""}`}
    initialResponse={town === scopeTownSlug(initialScope) ? initialResponse : undefined} scopeLabel={areaLabel(town ? scope : "county")}
    eventsHref={scopedBoardHref(scope, params.toString())} />;
}

export default function TodayEventsRecovery({ scoped = false, initialScope = "county", ...props }: TodayEventsProps & { scoped?: boolean } = {}) {
  if (!scoped) return <RecoverTodayEvents {...props} />;
  const town = scopeTownSlug(initialScope);
  const initialResponse = props.initialResponse && matchesTown(props.initialResponse, town)
    ? props.initialResponse : undefined;
  return <Suspense fallback={<TodayEventsRecoveryView response={initialResponse ?? null}
    scopeLabel={areaLabel(town ? initialScope : "county")} eventsHref={scopedBoardHref(initialScope)}
    weekendFriday={props.weekendFriday} evening={props.evening} />}>
    <ScopedTodayEvents {...props} initialScope={initialScope} initialResponse={initialResponse} />
  </Suspense>;
}

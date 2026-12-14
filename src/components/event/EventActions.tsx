"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarPlus, Share2, Check, ImageDown } from "lucide-react";
import { eventShareText, type EventShareInput } from "@/lib/events/share-text";
import { downloadEventCalendar } from "@/lib/events/calendar-download";
import type { CalendarEvent } from "@/lib/events/calendar";
import { haptic } from "@/lib/haptics";
import { track } from "@/lib/track";

/** Structural subset of EventWithMeta — callers pass the event directly. */
type EventActionsEvent = EventShareInput & CalendarEvent;

const ICON = "grid h-11 w-11 place-items-center rounded-[var(--app-radius-sm)] transition-colors hover:bg-[var(--app-bg-sunken)] active:scale-95";
/** The labeled action shape. ItineraryButton's labeled Save shares it, so the
 * three buttons in the event sheet stay one set. */
export const LABELED_EVENT_ACTION_CLASS =
  "tap-44-y inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--app-radius-md)] border px-3 text-[12px] font-semibold transition-colors hover:bg-[var(--app-bg-sunken)] active:scale-[0.98]";

export default function EventActions({
  event,
  actions = ["calendar", "share"],
  labeled = false,
  className = "",
}: {
  event: EventActionsEvent;
  actions?: Array<"calendar" | "share">;
  labeled?: boolean;
  className?: string;
}) {
  const [feedback, setFeedback] = useState<{ slug: string; manualUrl: string | null } | null>(null);
  const sharing = useRef(false);
  const manualUrl = feedback?.slug === event.slug ? feedback.manualUrl : null;
  const copied = feedback?.slug === event.slug && !manualUrl;
  const slug = encodeURIComponent(event.slug);

  useEffect(() => {
    if (!feedback || feedback.manualUrl) return;
    const timer = window.setTimeout(() => setFeedback(null), 1600);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const stop = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  function addToCalendar(e: React.MouseEvent) {
    stop(e);
    haptic("medium");
    track("calendar_add");
    downloadEventCalendar(event);
  }

  async function share(e: React.MouseEvent) {
    stop(e);
    if (sharing.current) return;
    haptic("light");
    const url = window.location.origin + "/events/" + slug;
    const text = eventShareText(event);
    sharing.current = true;
    setFeedback(null);
    try {
      // Keep the user gesture intact. Generating an image here can outlast
      // the browser's window for opening the share sheet.
      if (typeof navigator.share === "function") {
        try {
          await navigator.share({ title: event.title, text, url });
          return;
        } catch (error) {
          // Cancel must never put something on the clipboard.
          if (error && typeof error === "object" && "name" in error && error.name === "AbortError") return;
        }
      }
      try {
        await navigator.clipboard.writeText(text + "\n" + url);
        setFeedback({ slug: event.slug, manualUrl: null });
      } catch {
        setFeedback({ slug: event.slug, manualUrl: url });
      }
    } finally {
      sharing.current = false;
    }
  }

  return (
    <div className={`flex items-center ${labeled ? "gap-2" : "gap-1"} ${className}`}>
      {actions.includes("calendar") && (
        <button
          type="button"
          onClick={addToCalendar}
          aria-label={`Add ${event.title} to calendar`}
          title="Add to calendar"
          className={labeled ? LABELED_EVENT_ACTION_CLASS : ICON}
          style={{
            color: labeled ? "var(--app-ink-2)" : "var(--app-ink-3)",
            borderColor: labeled ? "var(--app-border)" : undefined,
          }}
        >
          <CalendarPlus className="h-4 w-4" strokeWidth={1.75} aria-hidden />
          {labeled ? <span>Add to calendar</span> : null}
        </button>
      )}
      {actions.includes("share") && (
        <button
          type="button"
          onClick={share}
          aria-label={copied ? "Details copied" : `Share ${event.title}`}
          title={copied ? "Details copied" : "Share"}
          className={labeled ? LABELED_EVENT_ACTION_CLASS : ICON}
          style={{
            color: copied
              ? "var(--app-positive)"
              : labeled
                ? "var(--app-ink-2)"
                : "var(--app-ink-3)",
            borderColor: labeled ? "var(--app-border)" : undefined,
          }}
        >
          {copied ? (
            <Check className="h-4 w-4" strokeWidth={2.25} aria-hidden />
          ) : (
            <Share2 className="h-4 w-4" strokeWidth={1.75} aria-hidden />
          )}
          {labeled ? <span>{copied ? "Details copied" : "Share"}</span> : null}
        </button>
      )}
      {actions.includes("share") && !labeled && (
        <a
          href={"/api/og?type=event&slug=" + slug + "&format=story"}
          download={event.slug + ".png"}
          aria-label={"Download story image for " + event.title}
          title="Download story image"
          className={ICON}
          style={{ color: "var(--app-ink-3)" }}
        >
          <ImageDown className="h-4 w-4" strokeWidth={1.75} aria-hidden />
        </a>
      )}
      {copied && <span className="sr-only" role="status">Event details copied</span>}
      {manualUrl && (
        <label className="flex min-w-0 w-[min(12rem,44vw)] flex-col gap-1 text-[13px] font-semibold">
          <span role="status">Copy this link</span>
          <input
            readOnly
            value={manualUrl}
            onFocus={e => e.currentTarget.select()}
            onClick={e => e.currentTarget.select()}
            className="min-h-11 min-w-0 rounded-[var(--app-radius-md)] border px-2 text-[16px] font-normal"
            style={{ borderColor: "var(--app-control-border)", color: "var(--app-ink)" }}
          />
        </label>
      )}
    </div>
  );
}

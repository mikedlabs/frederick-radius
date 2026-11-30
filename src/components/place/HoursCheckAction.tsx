"use client";

import { useState } from "react";
import { Check, Flag } from "lucide-react";
import { FEEDBACK_MAX_HOURS_NOTE, type HoursCheckReason } from "@/lib/feedback";

type HoursCheckState =
  | { status: "idle" }
  | { status: "flagging" }
  | { status: "submitting"; reason: HoursCheckReason }
  | { status: "submitted"; reason: HoursCheckReason }
  | { status: "error"; reason: HoursCheckReason };

/**
 * Inline field-guide verification stamp + "Still right?" confirm/flag control.
 *
 * Displays either "Verified [date] via [source]" or "Unverified, call ahead"
 * beside a compact confirm/flag action that submits to the moderated
 * /api/feedback queue (`source: "hours-check"`). Nothing mutates public data
 * until reviewed, and a receipt is shown only after durable HTTP 200 storage.
 */
export default function HoursCheckAction({
  placeSlug,
  placeName,
  verificationLabel,
  verified,
  hasDisplayedHours = true,
  bordered = false,
  className = "",
}: {
  placeSlug: string;
  placeName: string;
  verificationLabel: string;
  verified: boolean;
  hasDisplayedHours?: boolean;
  bordered?: boolean;
  className?: string;
}) {
  const [state, setState] = useState<HoursCheckState>({ status: "idle" });
  const [note, setNote] = useState("");

  async function submit(reason: HoursCheckReason, optionalNote?: string) {
    setState({ status: "submitting", reason });
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "hours-check",
          reason,
          resultRef: `/places/${placeSlug}`,
          pathname: typeof window === "undefined" ? `/places/${placeSlug}` : window.location.pathname,
          ...(optionalNote?.trim() ? { note: optionalNote.trim() } : {}),
        }),
      });
      if (!response.ok) {
        setState({ status: "error", reason });
        return;
      }
      setNote("");
      setState({ status: "submitted", reason });
    } catch {
      setState({ status: "error", reason });
    }
  }

  return (
    <div
      data-hours-check-action
      className={`${bordered ? "border-t pt-3 " : ""}${className}`.trim()}
      style={bordered ? { borderColor: "var(--app-border)" } : undefined}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p
          data-hours-verification-label
          data-hours-verified={verified ? "true" : "false"}
          className="font-mono text-[12px] font-medium leading-snug tabular-nums"
          style={{ color: verified ? "var(--app-forest-text)" : "var(--app-ink-2)" }}
        >
          {verificationLabel}
        </p>

        {state.status === "submitted" ? (
          <p
            role="status"
            data-hours-check-receipt
            className="text-[12px] font-medium"
            style={{ color: "var(--app-forest-text)" }}
          >
            {state.reason === "still_right"
              ? "Confirmed. Recorded for review."
              : "Flag sent for review."}
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {hasDisplayedHours && (
              <>
                <span className="text-[12px] font-medium" style={{ color: "var(--app-ink-3)" }}>
                  Still right?
                </span>
                <button
                  type="button"
                  disabled={state.status === "submitting"}
                  onClick={() => void submit("still_right")}
                  aria-label={`Confirm hours are still right for ${placeName}`}
                  className="tap-44 inline-flex min-h-11 items-center gap-1 rounded-[var(--app-radius-sm)] border px-2.5 text-[12px] font-semibold transition active:scale-[0.98] disabled:opacity-60"
                  style={{
                    borderColor: "var(--app-control-border)",
                    background: "var(--app-bg-elevated-solid)",
                    color: "var(--app-ink)",
                  }}
                >
                  <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} aria-hidden />
                  <span>{state.status === "submitting" && state.reason === "still_right" ? "Saving…" : "Yes"}</span>
                </button>
              </>
            )}
            <button
              type="button"
              disabled={state.status === "submitting"}
              aria-expanded={state.status === "flagging"}
              aria-label={`Flag changed hours for ${placeName}`}
              onClick={() => setState((prev) => (prev.status === "flagging" ? { status: "idle" } : { status: "flagging" }))}
              className="tap-44 inline-flex min-h-11 items-center gap-1 rounded-[var(--app-radius-sm)] border px-2.5 text-[12px] font-semibold transition active:scale-[0.98] disabled:opacity-60"
              style={{
                borderColor: state.status === "flagging" ? "var(--app-brand)" : "var(--app-control-border)",
                background: "var(--app-bg-elevated-solid)",
                color: state.status === "flagging" ? "var(--app-link)" : "var(--app-ink-2)",
              }}
            >
              <Flag className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
              <span>{hasDisplayedHours ? "Flag change" : "Report hours"}</span>
            </button>
          </div>
        )}
      </div>

      {state.status === "flagging" && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit("hours_changed", note);
          }}
          className="mt-2.5 flex flex-wrap items-center gap-2"
        >
          <label className="min-w-0 flex-1">
            <span className="sr-only">Optional note about hours change for {placeName}</span>
            <input
              type="text"
              maxLength={FEEDBACK_MAX_HOURS_NOTE}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="What changed? (optional, e.g. Closes at 8pm)"
              className="min-h-11 w-full rounded-[var(--app-radius-sm)] border px-3 text-[13px] outline-none focus:ring-2 focus:ring-[var(--app-focus)]"
              style={{
                borderColor: "var(--app-control-border)",
                background: "var(--app-bg-elevated-solid)",
                color: "var(--app-ink)",
              }}
            />
          </label>
          <button
            type="submit"
            className="tap-44 inline-flex min-h-11 shrink-0 items-center rounded-[var(--app-radius-sm)] px-3 text-[12.5px] font-semibold transition active:scale-[0.98]"
            style={{
              background: "var(--app-brand)",
              color: "var(--app-on-brand)",
            }}
          >
            Send flag
          </button>
          <button
            type="button"
            onClick={() => setState({ status: "idle" })}
            className="tap-44 inline-flex min-h-11 shrink-0 items-center px-2 text-[12.5px] font-medium"
            style={{ color: "var(--app-ink-2)" }}
          >
            Cancel
          </button>
        </form>
      )}

      {state.status === "error" && (
        <p
          role="alert"
          className="mt-2 text-[12px] font-medium"
          style={{ color: "var(--app-danger-text)" }}
        >
          Couldn&rsquo;t save that check right now. Try again in a moment.
        </p>
      )}
    </div>
  );
}

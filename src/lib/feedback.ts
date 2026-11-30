/**
 * Pure helpers for the visitor feedback intake. No DB or server-only imports here,
 * so the validation + row-shaping logic is unit-testable; the route handler in
 * src/app/api/feedback/route.ts composes these with the (fail-soft) DB write.
 *
 * Feedback lands in the existing `submissions` table with kind="feedback" — the
 * same intake queue the place/event/claim flows use — so no new migration is
 * needed and /admin already has a place to read it.
 */

/** A single note is capped so a runaway paste can't bloat a jsonb row. */
export const FEEDBACK_MAX_MESSAGE = 4000;
export const FEEDBACK_MAX_HOURS_NOTE = 400;
export const FEEDBACK_MAX_PATHNAME = 512;
export const FEEDBACK_MAX_VERSION = 80;

/**
 * Small, fixed correction vocabulary for Ask Radius. These values are safe to
 * aggregate because they describe the product miss, not the visitor's query.
 * The raw question and answer are deliberately never accepted by this path.
 */
export const ASK_CORRECTION_REASONS = {
  too_far: "Too far away",
  wrong_kind: "Wrong kind",
  hours_wrong: "Hours are wrong",
  closed: "Closed",
  unhelpful: "Not useful",
} as const;

export type AskCorrectionReason = keyof typeof ASK_CORRECTION_REASONS;

/** Fixed vocabulary for inline "Still right?" place hours checks. */
export const HOURS_CHECK_REASONS = {
  still_right: "Hours are still right",
  hours_changed: "Hours changed",
} as const;

export type HoursCheckReason = keyof typeof HOURS_CHECK_REASONS;
export type FeedbackSource = "feedback-widget" | "ask-correction" | "hours-check";

// Deliberately simple: catches typos ("a@b", no TLD) without rejecting valid
// unusual addresses. Email is optional; we only run this when the visitor
// actually typed one.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type ParsedFeedbackBase = {
  message: string;
  /** null when the tester left the reply field blank. */
  email: string | null;
  /** The surface the feedback came from, e.g. "/map". */
  pathname: string | null;
  /** Client-supplied build/version label, if the app ever exposes one. */
  version: string | null;
};

export type ParsedFeedback = ParsedFeedbackBase &
  (
    | {
        source: "feedback-widget";
        reason: null;
        resultRef: null;
      }
    | {
        source: "ask-correction";
        reason: AskCorrectionReason;
        /** Canonical local place/event route, never a query or answer. */
        resultRef: string | null;
      }
    | {
        source: "hours-check";
        reason: HoursCheckReason;
        /** Canonical local place route, e.g. "/places/dublin-roasters-frederick". */
        resultRef: string;
      }
  );

export type ParseResult =
  | { ok: true; value: ParsedFeedback }
  | { ok: false; error: string };

function askCorrectionReason(value: unknown): AskCorrectionReason | null {
  return typeof value === "string" &&
    Object.hasOwn(ASK_CORRECTION_REASONS, value)
    ? (value as AskCorrectionReason)
    : null;
}

function hoursCheckReason(value: unknown): HoursCheckReason | null {
  return typeof value === "string" &&
    Object.hasOwn(HOURS_CHECK_REASONS, value)
    ? (value as HoursCheckReason)
    : null;
}

/**
 * Keep correction references useful to the operator without accepting an
 * arbitrary URL or user-entered text. Query strings and fragments are dropped
 * because the canonical entity path is all the data-quality queue needs.
 */
function askCorrectionResultRef(value: unknown): string | null | undefined {
  if (value == null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const match = value
    .trim()
    .match(/^\/(?:places|events)\/[a-z0-9][a-z0-9-]{0,127}(?=[?#]|$)/i);
  return match?.[0] ?? undefined;
}

function hoursCheckPlaceRef(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = value
    .trim()
    .match(/^\/places\/[a-z0-9][a-z0-9-]{0,127}(?=[?#]|$)/i);
  return match?.[0] ?? null;
}

function askCorrectionMessage(
  reason: AskCorrectionReason,
  resultRef: string | null,
): string {
  const label = ASK_CORRECTION_REASONS[reason];
  return resultRef
    ? `Ask answer marked: ${label}. Result: ${resultRef}.`
    : `Ask answer marked: ${label}.`;
}

function hoursCheckMessage(
  reason: HoursCheckReason,
  resultRef: string,
  note: string | null,
): string {
  const label = HOURS_CHECK_REASONS[reason];
  return note
    ? `Hours check: ${label}. Place: ${resultRef}. Note: ${note}`
    : `Hours check: ${label}. Place: ${resultRef}.`;
}

/**
 * Validate + normalize a feedback POST body. Pure: shared by the route and the
 * unit test. Guards the cheap abuse vectors the brief calls for — empty check
 * and a hard length cap — and rejects a malformed reply address so a tester who
 * wanted a reply isn't silently unreachable.
 */
export function parseFeedback(raw: unknown): ParseResult {
  if (typeof raw !== "object" || raw === null) return { ok: false, error: "invalid-body" };
  const r = raw as Record<string, unknown>;

  const pathname =
    typeof r.pathname === "string" && r.pathname.trim()
      ? r.pathname.trim().slice(0, FEEDBACK_MAX_PATHNAME)
      : null;
  const version =
    typeof r.version === "string" && r.version.trim()
      ? r.version.trim().slice(0, FEEDBACK_MAX_VERSION)
      : null;

  const source: FeedbackSource =
    r.source === "ask-correction"
      ? "ask-correction"
      : r.source === "hours-check"
        ? "hours-check"
        : "feedback-widget";
  let correction: {
    reason: AskCorrectionReason;
    resultRef: string | null;
  } | null = null;
  let hoursCheck: {
    reason: HoursCheckReason;
    resultRef: string;
  } | null = null;
  let message: string;

  if (source === "ask-correction") {
    const reason = askCorrectionReason(r.reason);
    if (!reason) return { ok: false, error: "bad-reason" };
    const parsedResultRef = askCorrectionResultRef(r.resultRef);
    if (parsedResultRef === undefined) {
      return { ok: false, error: "bad-result-ref" };
    }
    correction = { reason, resultRef: parsedResultRef };
    message = askCorrectionMessage(reason, parsedResultRef);
  } else if (source === "hours-check") {
    const reason = hoursCheckReason(r.reason);
    if (!reason) return { ok: false, error: "bad-reason" };
    const placeRef = hoursCheckPlaceRef(r.resultRef);
    if (!placeRef) return { ok: false, error: "bad-result-ref" };
    const rawNote = typeof r.note === "string" ? r.note.trim() : "";
    if (rawNote.length > FEEDBACK_MAX_HOURS_NOTE) {
      return { ok: false, error: "too-long" };
    }
    hoursCheck = { reason, resultRef: placeRef };
    message = hoursCheckMessage(reason, placeRef, rawNote || null);
  } else {
    message = typeof r.message === "string" ? r.message.trim() : "";
    if (!message) return { ok: false, error: "empty" };
    if (message.length > FEEDBACK_MAX_MESSAGE) return { ok: false, error: "too-long" };
  }

  const rawEmail =
    typeof r.email === "string" ? r.email.trim().toLowerCase().slice(0, 254) : "";
  let email: string | null = null;
  if (rawEmail) {
    if (!EMAIL_RE.test(rawEmail)) return { ok: false, error: "bad-email" };
    email = rawEmail;
  }

  if (hoursCheck) {
    return {
      ok: true,
      value: {
        message,
        email,
        pathname,
        version,
        source: "hours-check",
        reason: hoursCheck.reason,
        resultRef: hoursCheck.resultRef,
      },
    };
  }

  return correction
    ? {
        ok: true,
        value: {
          message,
          email,
          pathname,
          version,
          source: "ask-correction",
          reason: correction.reason,
          resultRef: correction.resultRef,
        },
      }
    : {
        ok: true,
        value: {
          message,
          email,
          pathname,
          version,
          source: "feedback-widget",
          reason: null,
          resultRef: null,
        },
      };
}

/** The exact object handed to `db.insert(submissions)`. Kept as a typed shape
 *  so the write is unit-testable without a database. */
export type FeedbackRow = {
  kind: "feedback";
  payload: {
    message: string;
    pathname: string | null;
    version: string | null;
    /** Server-stamped deploy SHA (VERCEL_GIT_COMMIT_SHA), the reliable one. */
    commit: string | null;
    source: FeedbackSource;
    reason?: AskCorrectionReason | HoursCheckReason;
    result_ref?: string | null;
  };
  submitter_email: string | null;
};

/**
 * Shape a parsed note into the `submissions` insert values. The commit is
 * stamped server-side (the client can't read VERCEL_GIT_COMMIT_SHA), so an
 * admin can tie a report to the exact build without trusting client input.
 */
export function buildFeedbackRow(value: ParsedFeedback, commit: string | null): FeedbackRow {
  return {
    kind: "feedback",
    payload: {
      message: value.message,
      pathname: value.pathname,
      version: value.version,
      commit: commit && commit.trim() ? commit.trim().slice(0, 64) : null,
      source: value.source,
      ...(value.source === "ask-correction" || value.source === "hours-check"
        ? { reason: value.reason, result_ref: value.resultRef }
        : {}),
    },
    submitter_email: value.email,
  };
}

import { describe, it, expect } from "vitest";
import {
  parseFeedback,
  buildFeedbackRow,
  FEEDBACK_MAX_HOURS_NOTE,
  FEEDBACK_MAX_MESSAGE,
} from "@/lib/feedback";

describe("parseFeedback", () => {
  it("accepts a plain note and trims it, with no email", () => {
    const r = parseFeedback({ message: "  The map is quick.  ", pathname: "/map" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.message).toBe("The map is quick.");
      expect(r.value.email).toBeNull();
      expect(r.value.pathname).toBe("/map");
      expect(r.value.version).toBeNull();
    }
  });

  it("rejects an empty or whitespace-only message", () => {
    expect(parseFeedback({ message: "" }).ok).toBe(false);
    expect(parseFeedback({ message: "   " }).ok).toBe(false);
    expect(parseFeedback({}).ok).toBe(false);
    expect(parseFeedback(null).ok).toBe(false);
    expect(parseFeedback("nope").ok).toBe(false);
  });

  it("rejects a message past the length cap", () => {
    const tooLong = parseFeedback({ message: "x".repeat(FEEDBACK_MAX_MESSAGE + 1) });
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.error).toBe("too-long");
    // Exactly at the cap is fine.
    expect(parseFeedback({ message: "x".repeat(FEEDBACK_MAX_MESSAGE) }).ok).toBe(true);
  });

  it("keeps a valid email, lowercased; rejects a malformed one", () => {
    const good = parseFeedback({ message: "hi", email: "  Sam@Example.COM " });
    expect(good.ok && good.value.email).toBe("sam@example.com");
    const bad = parseFeedback({ message: "hi", email: "not-an-email" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toBe("bad-email");
  });

  it("clamps overlong pathname and version but keeps a message", () => {
    const r = parseFeedback({
      message: "note",
      pathname: "/" + "a".repeat(1000),
      version: "v".repeat(200),
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.pathname?.length).toBeLessThanOrEqual(512);
      expect(r.value.version?.length).toBeLessThanOrEqual(80);
    }
  });

  it("stores a note from a retired Fair page as plain feedback and drops its old fields", () => {
    const r = parseFeedback({
      message: "The entrance marker is one gate too far north.",
      pathname: "/moments/great-frederick-fair-2026",
      fairIssue: "map_wrong",
      fairContext: "Gate 3",
    });

    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toEqual({
      message: "The entrance marker is one gate too far north.",
      email: null,
      pathname: "/moments/great-frederick-fair-2026",
      version: null,
      source: "feedback-widget",
      reason: null,
      resultRef: null,
    });
    expect(buildFeedbackRow(r.value, "deploy456").payload).toEqual({
      message: "The entrance marker is one gate too far north.",
      pathname: "/moments/great-frederick-fair-2026",
      version: null,
      commit: "deploy456",
      source: "feedback-widget",
    });
  });

  it("accepts a bounded Ask correction without storing the question or answer", () => {
    const r = parseFeedback({
      source: "ask-correction",
      reason: "too_far",
      resultRef: "/places/far-away-coffee?from=ask#hours",
      pathname: "/ask",
      // Corrections build their note on the server; client prose is ignored.
      message: "private question and answer text",
    });

    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toMatchObject({
        source: "ask-correction",
        reason: "too_far",
        resultRef: "/places/far-away-coffee",
        pathname: "/ask",
        email: null,
        message:
          "Ask answer marked: Too far away. Result: /places/far-away-coffee.",
      });
      expect(r.value.message).not.toContain("private question");
    }
  });

  it("rejects unknown correction reasons and arbitrary result references", () => {
    const unknownReason = parseFeedback({
      source: "ask-correction",
      reason: "something_else",
    });
    expect(unknownReason.ok).toBe(false);
    if (!unknownReason.ok) expect(unknownReason.error).toBe("bad-reason");

    for (const resultRef of [
      "https://example.com/places/cafe",
      "/admin/feedback",
      "/places/../../private",
    ]) {
      const badRef = parseFeedback({
        source: "ask-correction",
        reason: "unhelpful",
        resultRef,
      });
      expect(badRef.ok).toBe(false);
      if (!badRef.ok) expect(badRef.error).toBe("bad-result-ref");
    }
  });

  it("accepts hours-check confirmations and flags with an optional bounded note", () => {
    const confirm = parseFeedback({
      source: "hours-check",
      reason: "still_right",
      resultRef: "/places/thai-table-frederick?returnTo=/nearby",
      pathname: "/places/thai-table-frederick",
    });
    expect(confirm.ok).toBe(true);
    if (confirm.ok) {
      expect(confirm.value).toMatchObject({
        source: "hours-check",
        reason: "still_right",
        resultRef: "/places/thai-table-frederick",
        message: "Hours check: Hours are still right. Place: /places/thai-table-frederick.",
      });
    }

    const flagged = parseFeedback({
      source: "hours-check",
      reason: "hours_changed",
      resultRef: "/places/dublin-roasters-coffee-frederick",
      pathname: "/places/dublin-roasters-coffee-frederick",
      note: "  Now closes at 5pm on Sundays.  ",
    });
    expect(flagged.ok).toBe(true);
    if (flagged.ok) {
      expect(flagged.value.message).toBe(
        "Hours check: Hours changed. Place: /places/dublin-roasters-coffee-frederick. Note: Now closes at 5pm on Sundays.",
      );
    }
  });

  it("rejects invalid hours-check reasons, missing or non-place refs, and overlong notes", () => {
    const badReason = parseFeedback({
      source: "hours-check",
      reason: "closed",
      resultRef: "/places/thai-table-frederick",
    });
    expect(badReason.ok).toBe(false);
    if (!badReason.ok) expect(badReason.error).toBe("bad-reason");

    for (const resultRef of [undefined, "", "/events/candlelight", "https://example.com/places/x"]) {
      const badRef = parseFeedback({
        source: "hours-check",
        reason: "still_right",
        resultRef,
      });
      expect(badRef.ok).toBe(false);
      if (!badRef.ok) expect(badRef.error).toBe("bad-result-ref");
    }

    const tooLong = parseFeedback({
      source: "hours-check",
      reason: "hours_changed",
      resultRef: "/places/thai-table-frederick",
      note: "x".repeat(FEEDBACK_MAX_HOURS_NOTE + 1),
    });
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.error).toBe("too-long");
  });
});

describe("buildFeedbackRow", () => {
  it("shapes a submissions insert with kind=feedback and a server commit stamp", () => {
    const row = buildFeedbackRow(
      {
        message: "Events load fast.",
        email: "a@b.co",
        pathname: "/events",
        version: null,
        source: "feedback-widget",
        reason: null,
        resultRef: null,
      },
      "abc123",
    );
    expect(row.kind).toBe("feedback");
    expect(row.submitter_email).toBe("a@b.co");
    expect(row.payload).toEqual({
      message: "Events load fast.",
      pathname: "/events",
      version: null,
      commit: "abc123",
      source: "feedback-widget",
    });
  });

  it("stores a null commit (and null email) when neither is present", () => {
    const row = buildFeedbackRow(
      {
        message: "note",
        email: null,
        pathname: null,
        version: null,
        source: "feedback-widget",
        reason: null,
        resultRef: null,
      },
      null,
    );
    expect(row.submitter_email).toBeNull();
    expect(row.payload.commit).toBeNull();
  });

  it("keeps an Ask correction structured in the existing feedback queue", () => {
    const parsed = parseFeedback({
      source: "ask-correction",
      reason: "hours_wrong",
      resultRef: "/events/alive-at-five",
      pathname: "/ask",
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(buildFeedbackRow(parsed.value, "deploy123")).toEqual({
      kind: "feedback",
      payload: {
        message:
          "Ask answer marked: Hours are wrong. Result: /events/alive-at-five.",
        pathname: "/ask",
        version: null,
        commit: "deploy123",
        source: "ask-correction",
        reason: "hours_wrong",
        result_ref: "/events/alive-at-five",
      },
      submitter_email: null,
    });
  });

  it("shapes an hours-check confirmation into the existing feedback queue", () => {
    const parsed = parseFeedback({
      source: "hours-check",
      reason: "hours_changed",
      resultRef: "/places/thai-table-frederick",
      pathname: "/places/thai-table-frederick",
      note: "Closed Mondays now",
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(buildFeedbackRow(parsed.value, "deploy789")).toEqual({
      kind: "feedback",
      payload: {
        message:
          "Hours check: Hours changed. Place: /places/thai-table-frederick. Note: Closed Mondays now",
        pathname: "/places/thai-table-frederick",
        version: null,
        commit: "deploy789",
        source: "hours-check",
        reason: "hours_changed",
        result_ref: "/places/thai-table-frederick",
      },
      submitter_email: null,
    });
  });

});

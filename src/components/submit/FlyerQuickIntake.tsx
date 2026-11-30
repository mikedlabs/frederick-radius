"use client";

import { useState } from "react";

interface ParsedDraft {
  title: string;
  venueName: string | null;
  municipality: string;
  submittedUrl: string | null;
  contentHash: string;
}

export default function FlyerQuickIntake() {
  const [urlOrText, setUrlOrText] = useState("");
  const [status, setStatus] = useState<"idle" | "parsing" | "saved" | "error">("idle");
  const [draft, setDraft] = useState<ParsedDraft | null>(null);
  const [persisted, setPersisted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlOrText.trim();
    if (!trimmed) return;
    setStatus("parsing");
    const isUrl = /^https?:\/\//i.test(trimmed);
    try {
      const res = await fetch("/api/submit/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isUrl
            ? { submissionKind: "event_url", submittedUrl: trimmed }
            : { submissionKind: "flyer_text", flyerText: trimmed },
        ),
      });
      if (!res.ok) {
        setStatus("error");
        return;
      }
      const json = (await res.json()) as { draft: ParsedDraft; persisted?: boolean };
      setDraft(json.draft);
      setPersisted(Boolean(json.persisted));
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  };

  return (
    <section
      className="mb-6 rounded-[var(--app-radius-lg)] border p-4"
      style={{
        borderColor: "var(--app-border)",
        background: "var(--app-bg-elevated-solid)",
      }}
      data-flyer-quick-intake
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2
          className="editorial-heading text-[16px] font-bold"
          style={{ color: "var(--app-ink)" }}
        >
          Instant URL or Flyer Intake
        </h2>
        <span
          className="telemetry-mono text-[11px] uppercase"
          style={{ color: "var(--app-ink-2)" }}
        >
          Draft helper
        </span>
      </div>
      <p className="mb-3 text-[13px]" style={{ color: "var(--app-ink-2)" }}>
        Paste a public event link or copy text from a local flyer to extract a structured draft.
      </p>
      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={urlOrText}
          onChange={(e) => setUrlOrText(e.target.value)}
          placeholder="https://... or paste flyer headline, date, and town"
          aria-label="Event URL or flyer text"
          className="min-h-11 flex-1 rounded-[var(--app-radius-md)] border px-3 text-[14px]"
          style={{
            borderColor: "var(--app-control-border)",
            background: "var(--app-bg)",
            color: "var(--app-ink)",
          }}
        />
        <button
          type="submit"
          disabled={status === "parsing" || !urlOrText.trim()}
          className="tap-44 tactile-press inline-flex items-center justify-center rounded-[var(--app-radius-md)] px-4 text-[13px] font-bold"
          style={{
            background: "var(--app-brand)",
            color: "var(--app-on-brand)",
          }}
        >
          {status === "parsing" ? "Parsing..." : "Stage draft"}
        </button>
      </form>
      {status === "saved" && draft && (
        <div
          className="mt-3 rounded-[var(--app-radius-md)] border p-3 text-[13px]"
          style={{
            borderColor: "var(--app-border)",
            background: "var(--app-bg-sunken)",
            color: "var(--app-ink)",
          }}
          role="status"
        >
          <p className="font-semibold">
            {persisted ? `Queued for verification: ${draft.title}` : `Draft extracted locally: ${draft.title}`}
          </p>
          <p className="telemetry-mono mt-1 text-[11px]" style={{ color: "var(--app-ink-2)" }}>
            Town: {draft.municipality} · Hash {draft.contentHash.slice(0, 10)}
          </p>
          {!persisted && (
            <p className="mt-1.5 text-[12px]" style={{ color: "var(--app-ink-2)" }}>
              This preview parsed your draft locally without saving it to the database. Use the full event form below to submit.
            </p>
          )}
        </div>
      )}
      {status === "error" && (
        <p className="mt-2 text-[12px]" style={{ color: "var(--app-danger-text)" }}>
          Could not parse that submission. Check the link or enter details below.
        </p>
      )}
    </section>
  );
}

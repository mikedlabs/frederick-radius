"use client";

import { useEffect, useState } from "react";
import { haptic } from "@/lib/haptics";
import {
  FIELD_PULSE_OPTIONS,
  type AggregatedPulseCount,
  type FieldPulseSignalType,
} from "@/lib/pulses/fieldPulseStore";

/**
 * Waze-style 1-tap expiring Field Pulse buttons for venue/event/garage drawers.
 * Zero open-text comment threads or star ratings; signals auto-expire by TTL.
 */
export default function FieldPulseBar({
  entityKind = "place",
  entitySlug,
  municipality,
}: {
  entityKind?: "place" | "event" | "garage";
  entitySlug: string;
  municipality?: string;
}) {
  const [pulses, setPulses] = useState<AggregatedPulseCount[]>([]);
  const [sentSignals, setSentSignals] = useState<Set<FieldPulseSignalType>>(new Set());
  const [submitting, setSubmitting] = useState<FieldPulseSignalType | null>(null);

  useEffect(() => {
    let active = true;
    setSentSignals(new Set());
    fetch(
      `/api/pulses?entityKind=${encodeURIComponent(entityKind)}&entitySlug=${encodeURIComponent(entitySlug)}`,
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { pulses?: AggregatedPulseCount[] } | null) => {
        if (active && json?.pulses) setPulses(json.pulses);
      })
      .catch(() => {
        // Offline graceful degradation
      });
    return () => {
      active = false;
    };
  }, [entityKind, entitySlug]);

  const options = FIELD_PULSE_OPTIONS.filter((opt) =>
    opt.entityKinds.includes(entityKind),
  );

  const triggerPulse = async (signalType: FieldPulseSignalType) => {
    if (submitting) return;
    haptic("light");
    setSubmitting(signalType);
    try {
      const res = await fetch("/api/pulses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityKind,
          entitySlug,
          signalType,
          municipality,
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as { pulses?: AggregatedPulseCount[] };
        if (json.pulses) setPulses(json.pulses);
        setSentSignals((prev) => new Set(prev).add(signalType));
      }
    } catch {
      // Offline graceful ignore
    } finally {
      setSubmitting(null);
    }
  };

  const countByType = new Map(pulses.map((p) => [p.signalType, p.count]));

  return (
    <div
      className="border-t pt-3"
      style={{ borderColor: "var(--app-border)" }}
      data-field-pulse-bar
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span
          className="text-caption font-semibold uppercase tracking-[0.08em]"
          style={{ color: "var(--app-ink-2)" }}
        >
          Live field pulse
        </span>
        <span
          className="telemetry-mono text-caption"
          style={{ color: "var(--app-ink-3)" }}
        >
          Auto-expires
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => {
          const count = countByType.get(option.type) ?? 0;
          const active = sentSignals.has(option.type) || count > 0;
          return (
            <button
              key={option.type}
              type="button"
              disabled={submitting === option.type}
              onClick={() => void triggerPulse(option.type)}
              className="tap-44 tactile-press inline-flex min-h-[38px] items-center gap-1.5 rounded-[var(--app-radius-md)] border px-2.5 py-1.5 text-meta font-semibold"
              style={{
                borderColor: active ? "var(--app-signal)" : "var(--app-border)",
                background: active
                  ? "var(--app-brand-tint-14)"
                  : "var(--app-surface-interactive)",
                color: active ? "var(--app-link)" : "var(--app-ink)",
              }}
            >
              <span>{option.label}</span>
              {count > 0 && (
                <span
                  className="telemetry-mono rounded-[var(--app-radius-sm)] px-1.5 py-0.5 text-caption"
                  style={{
                    background: "var(--app-bg)",
                    color: "var(--app-live-text)",
                  }}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

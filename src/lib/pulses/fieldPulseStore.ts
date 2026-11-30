export type FieldPulseSignalType =
  | "packed_now"
  | "patio_open"
  | "live_music_started"
  | "garage_full"
  | "flag_hours";

interface FieldPulseOption {
  type: FieldPulseSignalType;
  label: string;
  ttlMinutes: number;
  entityKinds: ReadonlyArray<"place" | "event" | "garage">;
}

export const FIELD_PULSE_OPTIONS: ReadonlyArray<FieldPulseOption> = [
  {
    type: "packed_now",
    label: "Packed right now",
    ttlMinutes: 90,
    entityKinds: ["place", "event"],
  },
  {
    type: "patio_open",
    label: "Patio open",
    ttlMinutes: 180,
    entityKinds: ["place"],
  },
  {
    type: "live_music_started",
    label: "Live music started",
    ttlMinutes: 120,
    entityKinds: ["place", "event"],
  },
  {
    type: "garage_full",
    label: "Garage full",
    ttlMinutes: 90,
    entityKinds: ["garage", "place"],
  },
  {
    type: "flag_hours",
    label: "Flag hours",
    ttlMinutes: 360,
    entityKinds: ["place", "event"],
  },
];

interface StoredPulseRecord {
  entityKind: "place" | "event" | "garage";
  entitySlug: string;
  signalType: FieldPulseSignalType;
  ipHash: string;
  createdAtMs: number;
  expiresAtMs: number;
}

const memoryPulseStore: StoredPulseRecord[] = [];

function pruneExpired(nowMs: number): void {
  for (let i = memoryPulseStore.length - 1; i >= 0; i -= 1) {
    if (memoryPulseStore[i]!.expiresAtMs <= nowMs) {
      memoryPulseStore.splice(i, 1);
    }
  }
}

export interface AggregatedPulseCount {
  signalType: FieldPulseSignalType;
  label: string;
  count: number;
  expiresAtIso: string;
}

export function recordFieldPulse({
  entityKind,
  entitySlug,
  signalType,
  ipHash,
  nowMs = Date.now(),
}: {
  entityKind: "place" | "event" | "garage";
  entitySlug: string;
  signalType: FieldPulseSignalType;
  ipHash: string;
  nowMs?: number;
}): AggregatedPulseCount[] {
  pruneExpired(nowMs);
  const spec = FIELD_PULSE_OPTIONS.find((o) => o.type === signalType);
  const ttlMs = (spec?.ttlMinutes ?? 90) * 60_000;

  // Deduplicate repeat taps from the same IP hash on the same entity + signal
  const existing = memoryPulseStore.find(
    (row) =>
      row.entityKind === entityKind &&
      row.entitySlug === entitySlug &&
      row.signalType === signalType &&
      row.ipHash === ipHash,
  );

  if (existing) {
    existing.expiresAtMs = nowMs + ttlMs;
  } else {
    memoryPulseStore.push({
      entityKind,
      entitySlug,
      signalType,
      ipHash,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + ttlMs,
    });
  }

  return getActiveFieldPulses(entityKind, entitySlug, nowMs);
}

export function getActiveFieldPulses(
  entityKind: "place" | "event" | "garage",
  entitySlug: string,
  nowMs = Date.now(),
): AggregatedPulseCount[] {
  pruneExpired(nowMs);
  const grouped = new Map<FieldPulseSignalType, { count: number; maxExpires: number }>();

  for (const row of memoryPulseStore) {
    if (row.entityKind !== entityKind || row.entitySlug !== entitySlug) continue;
    const prev = grouped.get(row.signalType) ?? { count: 0, maxExpires: 0 };
    grouped.set(row.signalType, {
      count: prev.count + 1,
      maxExpires: Math.max(prev.maxExpires, row.expiresAtMs),
    });
  }

  return FIELD_PULSE_OPTIONS.filter((opt) => grouped.has(opt.type)).map((opt) => {
    const entry = grouped.get(opt.type)!;
    return {
      signalType: opt.type,
      label: opt.label,
      count: entry.count,
      expiresAtIso: new Date(entry.maxExpires).toISOString(),
    };
  });
}

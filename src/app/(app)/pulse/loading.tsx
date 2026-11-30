
export default function PulseLoading() {
  return (
    <div className="relative space-y-5 pb-4" aria-label="Loading live county conditions" aria-busy="true">
      <div
        className="min-h-[280px] overflow-hidden border-y p-6 motion-safe:animate-pulse sm:rounded-[8px] sm:border"
        style={{
          borderColor: "var(--app-border)",
          background: "var(--app-bg-elevated-solid)",
          boxShadow: "var(--app-elev-1)",
        }}
      >
        <div className="h-2.5 w-28 rounded-full bg-[var(--app-ink-tint-8)]" />
        <div className="mt-7 h-9 w-4/5 max-w-md rounded-xl bg-[var(--app-ink-tint-8)]" />
        <div className="mt-3 h-3 w-full max-w-lg rounded-full bg-[var(--app-ink-tint-6)]" />
        <div className="mt-2 h-3 w-3/4 max-w-sm rounded-full bg-[var(--app-ink-tint-6)]" />
        <div className="mt-7 grid grid-cols-2 gap-2">
          <div className="h-9 rounded-lg bg-[var(--app-ink-tint-6)]" />
          <div className="h-9 rounded-lg bg-[var(--app-ink-tint-6)]" />
        </div>
      </div>
      <div className="h-16 border-y border-[var(--app-border)] bg-[var(--app-ink-tint-4)] motion-safe:animate-pulse" />
      <div className="grid grid-cols-2 gap-2.5">
        <div className="h-24 border-y border-[var(--app-border)] bg-[var(--app-ink-tint-4)] motion-safe:animate-pulse" />
        <div className="h-24 border-y border-[var(--app-border)] bg-[var(--app-ink-tint-4)] motion-safe:animate-pulse" />
      </div>
      <span className="sr-only">Checking weather, roads, power, schools, and emergency feeds…</span>
    </div>
  );
}

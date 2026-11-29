const ET = "America/New_York";

const fmtClock = (d: Date) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: ET,
    hour: "numeric",
    minute: "2-digit",
  }).format(d);

function formatDuration(minutesTotal: number): string {
  const clamped = Math.max(0, Math.round(minutesTotal));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  if (h <= 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/**
 * Calm, server-rendered SVG solar arc showing Frederick's sunrise, sunset,
 * total daylight length, and live sun position along the arc. Uses only
 * Brand System --app-* tokens and zero client JavaScript.
 */
export default function SolarArc({
  sunrise,
  sunset,
  now = new Date(),
}: {
  sunrise?: Date | null;
  sunset?: Date | null;
  now?: Date;
}) {
  if (!sunrise || !sunset) return null;

  const startMs = sunrise.getTime();
  const endMs = sunset.getTime();
  const spanMs = endMs - startMs;
  if (!Number.isFinite(spanMs) || spanMs <= 0) return null;

  const nowMs = now.getTime();
  const rawProgress = (nowMs - startMs) / spanMs;
  const isDaylight = rawProgress >= 0 && rawProgress <= 1;
  const clamped = Math.max(0, Math.min(1, rawProgress));
  const daylightMins = spanMs / 60_000;
  const remainingMins = Math.max(0, (endMs - nowMs) / 60_000);

  // Semicircle arc geometry in a 280x78 viewBox
  const W = 280;
  const H = 74;
  const cx = W / 2;
  const horizonY = 62;
  const rx = 108;
  const ry = 46;

  // Angle runs from PI (left, sunrise) to 0 (right, sunset)
  const angle = Math.PI * (1 - clamped);
  const sunX = cx + rx * Math.cos(angle);
  const sunY = horizonY - ry * Math.sin(angle);

  const leftX = cx - rx;
  const rightX = cx + rx;
  const fullArcPath = `M ${leftX} ${horizonY} A ${rx} ${ry} 0 0 1 ${rightX} ${horizonY}`;
  const elapsedArcPath =
    clamped > 0.005
      ? `M ${leftX} ${horizonY} A ${rx} ${ry} 0 0 1 ${sunX.toFixed(1)} ${sunY.toFixed(1)}`
      : null;

  const statusText = isDaylight
    ? `${formatDuration(remainingMins)} of daylight left`
    : rawProgress < 0
      ? `Sunrise at ${fmtClock(sunrise)}`
      : `${formatDuration(daylightMins)} of daylight today`;

  return (
    <div className="border-t pt-3" style={{ borderColor: "var(--app-border)" }}>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <p
          className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em]"
          style={{ color: "var(--app-ink-3)" }}
        >
          Daylight
        </p>
        <p
          className="font-mono text-[10.5px] font-medium tabular-nums"
          style={{ color: "var(--app-ink-2)" }}
        >
          {statusText}
        </p>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        height="auto"
        role="img"
        aria-label={`Sunrise ${fmtClock(sunrise)}, sunset ${fmtClock(sunset)}, ${formatDuration(daylightMins)} of daylight. ${statusText}.`}
        style={{ display: "block" }}
      >
        {/* Horizon line */}
        <line
          x1="12"
          y1={horizonY}
          x2={W - 12}
          y2={horizonY}
          stroke="var(--app-border)"
          strokeWidth="1"
        />
        {/* Full solar trajectory */}
        <path
          d={fullArcPath}
          fill="none"
          stroke="var(--app-border)"
          strokeWidth="1.75"
          strokeDasharray="3 4"
        />
        {/* Elapsed daylight arc */}
        {elapsedArcPath && (
          <path
            d={elapsedArcPath}
            fill="none"
            stroke="var(--app-accent)"
            strokeWidth="2.25"
            strokeLinecap="round"
          />
        )}
        {/* Sunrise and sunset horizon ticks */}
        <circle cx={leftX} cy={horizonY} r="2.5" fill="var(--app-ink-3)" />
        <circle cx={rightX} cy={horizonY} r="2.5" fill="var(--app-ink-3)" />
        {/* Live sun position marker during daylight */}
        {isDaylight && (
          <g>
            <circle
              cx={sunX.toFixed(1)}
              cy={sunY.toFixed(1)}
              r="7"
              fill="var(--app-accent)"
              opacity="0.22"
            />
            <circle
              cx={sunX.toFixed(1)}
              cy={sunY.toFixed(1)}
              r="4"
              fill="var(--app-brand)"
              stroke="var(--app-bg-elevated-solid)"
              strokeWidth="1.5"
            />
          </g>
        )}
      </svg>

      <div
        className="mt-1 flex items-center justify-between font-mono text-[11px] tabular-nums"
        style={{ color: "var(--app-ink-2)" }}
      >
        <span className="uppercase tracking-[0.06em]">
          Sunrise {fmtClock(sunrise)}
        </span>
        <span className="text-[10px]" style={{ color: "var(--app-ink-3)" }}>
          {formatDuration(daylightMins)}
        </span>
        <span className="uppercase tracking-[0.06em]">
          Sunset {fmtClock(sunset)}
        </span>
      </div>
    </div>
  );
}

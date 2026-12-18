import { sourceTimeMs } from "./source-time";

/** Seven elapsed days from the source observation, independent of deployment time. */
export const HOURS_MAX_AGE_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Legacy generated rows still carry this marker. It cannot relax runtime checks. */
export function hoursFreshnessEnforced(): true {
  return true;
}

/**
 * True when a verification timestamp is inside the freshness window.
 * A missing or unparseable timestamp is stale by definition: the policy
 * never gives the benefit of the doubt to data it cannot date.
 */
export function isHoursFresh(
  verifiedAtIso: string | undefined,
  now: Date = new Date(),
  maxAgeDays: number = HOURS_MAX_AGE_DAYS,
): boolean {
  const age = now.getTime() - sourceTimeMs(verifiedAtIso);
  return age >= 0 && age <= Math.min(maxAgeDays, HOURS_MAX_AGE_DAYS) * DAY_MS;
}

/** A projected status without a weekly table also needs a deadline from
 * its producer. Source age alone cannot prove it is still before closing. */
export function mayAssertCompactHours(evidence: {
  hours_verified?: boolean;
  hours_updated_at?: string;
  hoursExpires?: string;
}, now: Date): boolean {
  return sourceTimeMs(evidence.hoursExpires) > now.getTime()
    && mayAssertOpenState(evidence.hours_verified, evidence.hours_updated_at, now);
}

/**
 * The single decision every read path asks: may this row assert an open or
 * closed state? Both explicit verification and a fresh timestamp are required.
 */
export function mayAssertOpenState(
  hoursVerified: boolean | undefined,
  hoursUpdatedAtIso: string | undefined,
  now: Date = new Date(),
): boolean {
  return hoursVerified === true && isHoursFresh(hoursUpdatedAtIso, now);
}

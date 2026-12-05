import { eventHasEndOfDaySentinel } from "../src/lib/eventWhenLabel";

/**
 * Guard synthetic Playwright event fixtures against Eastern 23:58-23:59 and
 * 00:58-00:59 end-of-day sentinel windows so late-night CI runs never demote
 * a fixture from "live" to "today" out of sync with sibling fixtures.
 */
export function sentinelSafeEndISO(startsAtIso: string, targetEndMs: number): string {
  let candidateMs = targetEndMs;
  for (let i = 0; i < 4; i++) {
    const candidateIso = new Date(candidateMs).toISOString();
    if (!eventHasEndOfDaySentinel({ starts_at: startsAtIso, ends_at: candidateIso })) {
      return candidateIso;
    }
    candidateMs += 15 * 60_000;
  }
  return new Date(candidateMs).toISOString();
}

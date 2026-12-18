import { describe, expect, it } from "vitest";
import { currentPins } from "./useCurrentPins";
import type { MapPinPlace } from "./types";

describe("pin confidence", () => {
  const row = { slug: "sample", hours_verified: true, hours_updated_at: "2026-12-10T12:00:00Z",
    open_status: { state: "open", closingSoon: false, closesAt: "21:00" } } as MapPinPlace;
  it("keeps the original array only for usable evidence", () => {
    const pins = [row];
    const at = new Date("2026-12-17T12:00:00Z");
    expect(currentPins(pins, at)).toBe(pins);
    for (const patch of [{ hours_verified: false }, { hours_updated_at: undefined },
      { hoursExpires: at.toISOString() }, { hoursExpires: "broken" }, { hours_updated_at: "2026-12-10T11:59:59Z" }]) {
      expect(currentPins([{ ...row, ...patch }], at)[0].open_status.state).toBe("unknown");
    }
    expect(pins[0].open_status.state).toBe("open");
  });
});

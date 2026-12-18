import { describe, expect, it } from "vitest";
import { currentPins } from "./useCurrentPins";
import type { MapPinPlace } from "./types";

describe("pin confidence", () => {
  const row = { slug: "sample", hours_verified: true, hours_updated_at: "2026-12-10T12:00:00Z",
    hoursExpires: "2026-12-17T12:00:00.001Z",
    open_status: { state: "open", closingSoon: false, closesAt: "21:00" } } as MapPinPlace;
  it("keeps the original array only for usable evidence", () => {
    const pins = [row];
    const at = new Date("2026-12-17T12:00:00Z");
    expect(currentPins(pins, null)[0].open_status.state).toBe("unknown");
    expect(currentPins(pins, at)).toBe(pins);
    for (const patch of [{ hours_verified: false }, { hours_updated_at: undefined },
      { hoursExpires: undefined }, { hoursExpires: at.toISOString() }, { hoursExpires: "broken" }, { hours_updated_at: "2026-12-10T11:59:59Z" }]) {
      expect(currentPins([{ ...row, ...patch }], at)[0].open_status.state).toBe("unknown");
    }
    expect(pins[0].open_status.state).toBe("open");
  });

  it("keeps location-only markers available with unknown hours even when a check date is supplied", () => {
    const location = { ...row };
    Reflect.deleteProperty(location, "open_status");
    for (const clock of [null, new Date("2026-12-17T12:00:00Z")]) {
      expect(currentPins([location], clock)[0]).toMatchObject({
        slug: row.slug, hours_verified: false, open_status: { state: "unknown" },
      });
    }
  });

  it("recomputes Saved and radius schedules without trusting a precomputed status", () => {
    const full = { ...row, hours_updated_at: "2026-12-16T16:00:00Z", hoursExpires: undefined,
      hours: { thu: [{ open: "08:00", close: "11:00" }] } };
    const before = new Date("2026-12-17T15:59:00Z");
    expect(currentPins([full], before)[0]).toMatchObject({
      open_status: { state: "closing-soon" }, hoursExpires: "2026-12-17T16:00:00.000Z",
    });
    expect(currentPins([full], new Date("2026-12-17T16:00:00Z"))[0].open_status.state).toBe("closed");
    expect(currentPins([{ ...full, is_operational: "closed_temporarily" }], before)[0].open_status.state).toBe("unknown");
  });
});

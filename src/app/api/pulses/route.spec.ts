import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSql } from "@/lib/db/client";
import { GET, POST } from "./route";

vi.mock("@/lib/db/client", () => ({
  getSql: vi.fn(),
}));

describe("/api/pulses persistence and fallback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reads from Postgres and marks persistence as database when field_pulses exists", async () => {
    const sqlMock = vi.fn().mockResolvedValue([
      {
        signal_type: "packed_now",
        count: 3,
        max_expires: "2026-11-30T23:30:00.000Z",
      },
    ]);
    vi.mocked(getSql).mockReturnValue(sqlMock as never);

    const req = new NextRequest(
      "https://frederickradius.app/api/pulses?entityKind=place&entitySlug=gravel-and-grind-frederick",
      { headers: { "x-forwarded-for": "198.51.100.10" } },
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Pulse-Persistence")).toBe("database");
    const body = await res.json();
    expect(body.persistence).toBe("database");
    expect(body.pulses).toEqual([
      {
        signalType: "packed_now",
        label: "Packed right now",
        count: 3,
        expiresAtIso: "2026-11-30T23:30:00.000Z",
      },
    ]);
  });

  it("writes to Postgres using server-side interval math and returns database persistence", async () => {
    const sqlMock = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          signal_type: "flag_hours",
          count: 1,
          max_expires: "2026-12-01T04:00:00.000Z",
        },
      ]);
    vi.mocked(getSql).mockReturnValue(sqlMock as never);

    const req = new NextRequest("https://frederickradius.app/api/pulses", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://frederickradius.app",
        host: "frederickradius.app",
        "x-forwarded-for": "198.51.100.11",
      },
      body: JSON.stringify({
        entityKind: "place",
        entitySlug: "gravel-and-grind-frederick",
        signalType: "flag_hours",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(201);
    expect(res.headers.get("X-Pulse-Persistence")).toBe("database");
    const body = await res.json();
    expect(body.persistence).toBe("database");
    expect(body.pulses[0]?.signalType).toBe("flag_hours");
    expect(sqlMock).toHaveBeenCalledTimes(2);
  });

  it("falls back cleanly to ephemeral-preview when table 0046 has not been applied yet", async () => {
    const sqlMock = vi.fn().mockRejectedValue(Object.assign(new Error("relation does not exist"), { code: "42P01" }));
    vi.mocked(getSql).mockReturnValue(sqlMock as never);

    const req = new NextRequest(
      "https://frederickradius.app/api/pulses?entityKind=place&entitySlug=dublin-roasters-coffee",
      { headers: { "x-forwarded-for": "198.51.100.12" } },
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Pulse-Persistence")).toBe("ephemeral-preview");
    const body = await res.json();
    expect(body.persistence).toBe("ephemeral-preview");
  });
});

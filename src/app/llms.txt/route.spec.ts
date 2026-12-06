import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /llms.txt", () => {
  it("lists all 12 incorporated municipalities plus Urbana", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("## Covered Incorporated Municipalities (12)");
    expect(text).toContain("- [Frederick City](/m/frederick):");
    expect(text).toContain("- [Rosemont](/m/rosemont):");
    expect(text).toContain("## Covered Unincorporated Communities (1)");
    expect(text).toContain("- [Urbana](/m/urbana):");
  });
});

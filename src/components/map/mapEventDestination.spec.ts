import { describe, expect, it } from "vitest";
import { readLinkedEventMap } from "@/components/event/linkedEventLocation";
import { mapEventDestination } from "./mapEventDestination";

const late = { slug: "winter-show", municipality: "frederick", starts_at: "2026-12-11T20:00:00-05:00" };

describe("county map event handoff", () => {
  it("keeps the performance, actual local day and applicable town, including after midnight UTC", () => {
    const url = new URL(mapEventDestination(late, "town:frederick")!, "https://example.test");
    expect(url.pathname).toBe("/events");
    expect(url.search).toBe("?in=frederick&d=2026-12-11");
    expect(readLinkedEventMap(url.hash)?.selectedId).toBe("winter-show@@2026-12-12T01:00:00.000Z");
    expect(mapEventDestination({ ...late, starts_at: "2026-12-11T18:00:00-05:00" }, "town:frederick")).not.toBe(url.pathname + url.search + url.hash);
  });

  it("does not filter out a visitor's selection across town lines or construct malformed links", () => {
    expect(mapEventDestination(late, "town:brunswick")).toContain("in=county");
    expect(mapEventDestination({ ...late, slug: "../map" }, null)).toBeNull();
    expect(mapEventDestination({ ...late, starts_at: "" }, null)).toBeNull();
  });
});

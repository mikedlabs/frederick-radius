import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { GET } from "./route";

vi.mock("@/lib/events/event-archive-lookup", () => ({ archivedEventBySlugForRender: vi.fn(async () => null) }));

describe("public card renderer", () => {
  it.each([
    ["type=event&slug=baker-park-summer-concert-2026-06-07", 1200, 630, true],
    ["type=event&slug=frederick-festival-of-the-arts-2026&format=story", 1080, 1920, true],
    ["type=event&slug=weinberg-cinema-series-2026-summer", 1200, 630, false],
    ["type=outing&stop=p.baker-park-frederick&stop=p.carroll-creek-linear-park-frederick", 1200, 630, true],
  ] as const)("renders %s offline with no embedded camera data", async (query, width, height, photo) => {
    const response = await GET(new Request("https://frederickradius.app/api/og?" + query));
    const bytes = Buffer.from(await response.arrayBuffer());
    const metadata = await sharp(bytes).metadata();
    expect(metadata).toMatchObject({ format: "png", width, height });
    expect(metadata.exif).toBeUndefined();
    if (photo) {
      const sample = await sharp(bytes).extract({ left: 10, top: 10, width: 400, height: 340 }).png().toBuffer();
      const stats = await sharp(sample).stats();
      expect(stats.entropy).toBeGreaterThan(3);
    }
  }, 15_000);
});

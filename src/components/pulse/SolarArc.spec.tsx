import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import SolarArc from "./SolarArc";

describe("SolarArc", () => {
  const sunrise = new Date("2026-11-29T12:08:00.000Z"); // 7:08 AM EST
  const sunset = new Date("2026-11-29T21:48:00.000Z");  // 4:48 PM EST

  it("renders a live sun dot and remaining daylight during daytime", () => {
    const html = renderToStaticMarkup(
      <SolarArc
        sunrise={sunrise}
        sunset={sunset}
        now={new Date("2026-11-29T17:00:00.000Z")}
      />,
    );
    expect(html).toContain('role="img"');
    expect(html).toContain("Sunrise 7:08 AM");
    expect(html).toContain("Sunset 4:48 PM");
    expect(html).toContain("4h 48m of daylight left");
    expect(html).toContain('fill="var(--app-brand)"');
  });

  it("omits the live sun dot after sunset while showing total daylight", () => {
    const html = renderToStaticMarkup(
      <SolarArc
        sunrise={sunrise}
        sunset={sunset}
        now={new Date("2026-11-29T23:00:00.000Z")}
      />,
    );
    expect(html).toContain("9h 40m of daylight today");
    expect(html).not.toContain('fill="var(--app-brand)"');
  });
});

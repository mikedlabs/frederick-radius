import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MUNICIPALITIES } from "@/data/municipalities";
import TownEmblem from "./TownEmblem";

describe("TownEmblem", () => {
  it("renders a decorative SVG emblem for every Frederick County community", () => {
    for (const m of MUNICIPALITIES) {
      const html = renderToStaticMarkup(<TownEmblem slug={m.slug} />);
      expect(html).toContain("<svg");
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain('stroke="currentColor"');
    }
  });
});

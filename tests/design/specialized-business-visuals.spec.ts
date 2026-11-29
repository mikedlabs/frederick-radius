import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

describe("specialized business identity visuals", () => {
  it("uses canonical place media in live tap-list headers", () => {
    const source = read("src/components/beer/OnTapNow.tsx");

    expect(source).toContain("clientPlaceBySlug(menu.slug)");
    expect(source).toContain(
      "<PlaceMedallion place={breweryPlace} size={44} />",
    );
    expect(source).toContain('href={`/places/${menu.slug}`}');
    expect(source).toContain("details and photo credits");
  });
});

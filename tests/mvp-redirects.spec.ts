import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";
import sitemap from "@/app/sitemap";

const RETIRED_ROUTES: ReadonlyArray<readonly [string, string]> = [
  ["/concept/wlr", "/today"],
  ["/pitch", "/about"],
  ["/wheel", "/today"],
  ["/fair", "/events"],
  ["/fair-photo-viewer", "/events"],
  ["/overhead", "/pulse"],
  ["/rhythm", "/map"],
  ["/numbers", "/about"],
  ["/signals", "/pulse"],
  ["/collect", "/about"],
  ["/from-above/preview", "/map"],
  ["/dear-frederick", "/about"],
  ["/archive", "/towns"],
  ["/history", "/towns"],
  ["/markers", "/map"],
  ["/nonprofits", "/contacts"],
  ["/moments/in-the-street-2026", "/events"],
  ["/collections/kid-energy-burners", "/events?intent=family"],
  ["/collections", "/map"],
  ["/beer", "/search?q=brewery"],
  ["/food-trucks", "/search?q=food+truck"],
  ["/brunch", "/search?q=brunch"],
  ["/happy-hour", "/today#happy-hours"],
  ["/deals", "/search?q=food"],
  ["/reserve", "/search?q=restaurant"],
  ["/live-music", "/events?intent=music"],
  ["/movies", "/events"],
  ["/sports", "/events"],
  ["/check-a-date", "/events/calendar"],
  ["/shipping", "/search?q=shipping"],
  ["/cameras", "/pulse"],
  ["/scanner", "/pulse"],
  ["/rivers", "/parks"],
  ["/emergency-vet", "/emergency#pets"],
];

function matchesSource(source: string, pathname: string): boolean {
  if (source === pathname) return true;
  if (source.endsWith("/:path*")) {
    const prefix = source.slice(0, -"/:path*".length);
    return pathname === prefix || pathname.startsWith(`${prefix}/`);
  }
  return false;
}

describe("MVP route retirement redirects", () => {
  it("permanently redirects every retired route to its kept MVP destination without chains", async () => {
    const redirects = (await nextConfig.redirects?.()) ?? [];
    const pathRedirects = redirects.filter((rule) => !rule.has?.length);

    for (const [retiredPath, expectedDestination] of RETIRED_ROUTES) {
      const rule = pathRedirects.find((candidate) => matchesSource(candidate.source, retiredPath));
      expect(rule, `Missing permanent redirect for ${retiredPath}`).toBeDefined();
      expect(rule?.permanent).toBe(true);
      expect(rule?.destination).toBe(expectedDestination);

      const destPath = new URL(expectedDestination, "https://frederickradius.app").pathname;
      const chained = pathRedirects.find((candidate) => matchesSource(candidate.source, destPath));
      expect(chained, `Redirect chain detected: ${retiredPath} -> ${destPath}`).toBeUndefined();
    }
  });

  it("keeps all retired routes out of sitemap.xml", async () => {
    const entries = await sitemap();
    const pathnames = new Set(entries.map((entry) => new URL(String(entry.url)).pathname));

    for (const [retiredPath] of RETIRED_ROUTES) {
      expect(pathnames.has(retiredPath), `Retired route still in sitemap: ${retiredPath}`).toBe(false);
    }
  });
});

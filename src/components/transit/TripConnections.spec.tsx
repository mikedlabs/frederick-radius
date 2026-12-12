// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OVERLAYS, parseLayersParam } from "@/lib/overlays";
import { CURRENT_TRANSIT_STOPS } from "@/lib/transit-static";
import TripConnections from "./TripConnections";

function links() {
  const root = document.createElement("div");
  root.innerHTML = renderToStaticMarkup(<TripConnections />);
  return [...root.querySelectorAll<HTMLAnchorElement>("#connections a")];
}

describe("Transit connections", () => {
  it("opens the City walking map at the served MARC stop and requests only ready overlays", () => {
    const maps = links()
      .filter((link) => link.pathname === "/map")
      .map((link) => new URLSearchParams(link.search));
    const station = CURRENT_TRANSIT_STOPS.find((stop) => stop.id === "162847")!;
    expect(maps).toHaveLength(3);
    expect(maps[0].get("at")).toBe(`${station.lat},${station.lng}`);
    const transit = maps.filter((query) => query.get("mode") === "guide" && query.get("from") === "transit");
    const layers = transit.flatMap((query) => parseLayersParam(query.get("layers")));
    expect(layers).toEqual(["mobility", "park-and-ride", "bikeways"]);
    for (const layer of layers) {
      expect(OVERLAYS.find((entry) => entry.key === layer)?.ready).toBe(true);
    }
    expect(links()[3].getAttribute("href")).toBe("/pulse?open=traffic");
  });

  it("separates the three official notice pages from the in-app maps", () => {
    const external = links().filter((link) => link.target === "_blank");
    expect(external.map((link) => link.href)).toEqual([
      "https://www.cityoffrederickmd.gov/1619/Traffic",
      "https://www.frederickcountymd.gov/5052/Roads-Closed",
      "https://chart.maryland.gov/incidents/getincidents",
    ]);
    for (const link of external) expect(link.rel).toContain("noopener");
  });
});

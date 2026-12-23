// @vitest-environment jsdom
import { type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import schedule from "../../../tests/fixtures/marc-holiday-2026.json" with { type: "json" };
import { scheduledMarcStationPins } from "@/lib/integrations/marcTrains";
import AppMapSelectionSurfaces from "./AppMapSelectionSurfaces";
import type { MarcStationPin } from "./types";

// Exercise the production popup content without starting a Mapbox instance.
vi.mock("react-map-gl/mapbox", () => ({ Popup: ({ children }: { children: ReactNode }) => children }));

function selectionText(marcStations: MarcStationPin[], compactMapViewport: boolean) {
  const props: ComponentProps<typeof AppMapSelectionSurfaces> = {
    dock: true, compactMapViewport, marcPeek: "Frederick", marcStations, selectedDiscovery: null,
    selectedDiscoveryIndex: 0, discoveryDeckLength: 0, showDiscoveryAt: vi.fn(), selectedEvent: null,
    selected: null, rawSelectionContext: null, civicTown: null, selectedAerial: null, selectedCemetery: null,
    spotSelection: null, spotContext: null, peekPlace: null, parkingPeek: null, foodTruckPeek: null,
    selectedTransitStop: null, eventGroup: null, clusterRows: null, amenityCluster: false,
    openClusterRow: vi.fn(), userLoc: null, utilityPoints: [], places: [], events: [], parking: [],
    clearMapSelection: vi.fn(), openPlaceSheet: vi.fn(), focusPlaceFromSpot: vi.fn(), focusEventFromGroup: vi.fn(),
  };
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(<AppMapSelectionSurfaces {...props} />);
  return container.textContent;
}

describe.each([true, false])("MARC station selection, compact viewport %s", (compact) => {
  it("preserves unknown, published and empty schedules up to the selected station", () => {
    const eve = new Date("2026-12-24T04:30:00-05:00");
    const unavailable = scheduledMarcStationPins(eve, { ...schedule, stops: {} });
    const unknown = selectionText(unavailable, compact);
    expect(unknown).toContain("Today's MARC departure times are unavailable.");
    expect(unknown).not.toContain("No more departures");
    expect(unknown).not.toContain("6:05 AM");

    const published = selectionText(scheduledMarcStationPins(eve, schedule), compact);
    expect(published).toContain("6:05 AM");
    expect(published).not.toContain("unavailable");

    const closed = selectionText(scheduledMarcStationPins(new Date("2026-12-25T04:30:00-05:00"), schedule), compact);
    expect(closed).toContain("No more departures are scheduled today.");
    expect(closed).not.toContain("unavailable");
  });
});

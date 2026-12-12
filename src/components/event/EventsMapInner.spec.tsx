// @vitest-environment jsdom
import { act, type PropsWithChildren } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EventsMapInner, { type EventPin } from "./EventsMapInner";

const map = vi.hoisted(() => ({
  fitBounds: vi.fn(),
  jumpTo: vi.fn(),
  easeTo: vi.fn(),
  project: vi.fn(() => ({ x: 200, y: 130 })),
  getCanvas: vi.fn(),
}));
let onLoad: () => void;
let onResize: () => void;
let onZoom: (e: { viewState: { zoom: number } }) => void;
let onError: (event: { error: Error }) => void;
vi.mock("react-map-gl/maplibre", async () => {
  const { forwardRef, useEffect, useImperativeHandle } = await import("react");
  type MapProps = PropsWithChildren<{
    onLoad: () => void;
    onResize: () => void;
    onZoom: typeof onZoom;
    onError: (event: { error: Error }) => void;
  }>;
  return {
    default: forwardRef<typeof map, MapProps>(function MockMap(props, ref) {
      useImperativeHandle(ref, () => map);
      useEffect(() => {
        onLoad = props.onLoad;
        onResize = props.onResize;
        onZoom = props.onZoom;
        onError = props.onError;
      }, [props]);
      return <div>{props.children}</div>;
    }),
    Marker: ({ children }: PropsWithChildren) => <div>{children}</div>,
    AttributionControl: () => null,
    NavigationControl: () => null,
  };
});
vi.mock("@/components/map/useFrederickFlavorStyle", () => ({ installFrederickMapLibreGlobals: vi.fn() }));
vi.mock("@/lib/map/frederickFlavorStyle", () => ({ buildFrederickFlavorStyle: () => ({ version: 8, sources: {}, layers: [] }) }));

const base = { slug: "concert", title: "Matinee", geom: { lng: -77.413, lat: 39.414 }, category: "music" };
const shows: EventPin[] = [
  { ...base, id: "matinee", ordinal: 1 },
  { ...base, id: "encore", title: "Evening concert", ordinal: 2 },
  { ...base, id: "elsewhere", title: "Second venue", geom: { lng: -77.4, lat: 39.40 }, ordinal: 3 },
];
describe("linked event map", () => {
  let host: HTMLDivElement;
  let root: Root;
  let canvas: HTMLCanvasElement;
  const select = vi.fn();
  function render(events: EventPin[], selectedId: string | null = null) {
    act(() => root.render(<EventsMapInner events={events} selectedId={selectedId} onSelect={select} />));
  }
  const buttons = () => [...host.querySelectorAll<HTMLButtonElement>("button[data-event-map-marker]")];
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.clearAllMocks();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    canvas = document.createElement("canvas");
    Object.defineProperties(canvas, { clientWidth: { value: 400 }, clientHeight: { value: 260 } });
    map.getCanvas.mockReturnValue(canvas);
    map.project.mockReturnValue({ x: 200, y: 130 });
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  it("groups exact coordinates and cycles distinct occurrences of the same series in agenda order", () => {
    render(shows);
    act(() => { onLoad(); onZoom({ viewState: { zoom: 14 } }); });
    expect(buttons()).toHaveLength(2);
    expect(buttons()[0].getAttribute("aria-label")).toContain("2 events here");
    act(() => buttons()[0].click());
    expect(select).toHaveBeenLastCalledWith("matinee");
    render(shows, "matinee");
    expect(buttons()[0].getAttribute("aria-pressed")).toBe("true");
    expect(buttons()[0].getAttribute("aria-label")).toContain("Select event 2: Evening concert");
    act(() => buttons()[0].click());
    expect(select).toHaveBeenLastCalledWith("encore");
    render(shows, "encore");
    expect(buttons()[0].dataset.eventMapMarker).toBe("encore");
    expect(buttons()[0].textContent).toBe("2×2");
    act(() => buttons()[0].click());
    expect(select).toHaveBeenLastCalledWith("matinee");
    render(shows, null);
    expect(buttons().every(button => button.getAttribute("aria-pressed") === "false")).toBe(true);
  });
  it("opens a crowded block before selecting a show and regroups after zooming out", () => {
    render(shows, "encore");
    act(() => onLoad());
    expect(buttons()).toHaveLength(1);
    expect(buttons()[0].getAttribute("aria-label")).toContain("3 events at 2 locations");
    expect(buttons()[0].dataset.eventMapMarker).toBe("encore");
    act(() => buttons()[0].click());
    expect(select).not.toHaveBeenCalled();
    const { center, zoom, offset } = map.easeTo.mock.calls[0][0];
    expect(offset).toEqual([-26, -26]);
    expect(zoom).toBeGreaterThan(10);
    expect(center[0]).toBeCloseTo(-77.4065);
    act(() => onZoom({ viewState: { zoom } }));
    expect(buttons()).toHaveLength(2);
    act(() => buttons()[1].click());
    expect(select).toHaveBeenCalledWith("elsewhere");
    act(() => onZoom({ viewState: { zoom: 10 } }));
    expect(buttons()).toHaveLength(1);
  });
  it("keeps two almost coincident entrances reachable at maximum zoom", () => {
    const close = { ...shows[2], geom: { ...base.geom, lng: base.geom.lng + .000001 } };
    render([shows[0], close], "matinee");
    act(() => { onLoad(); onZoom({ viewState: { zoom: 19 } }); });
    expect(buttons()).toHaveLength(1);
    act(() => buttons()[0].click());
    expect(select).toHaveBeenLastCalledWith("elsewhere");
    expect(map.jumpTo).not.toHaveBeenCalled();
    render([shows[0], close], "elsewhere");
    act(() => buttons()[0].click());
    expect(select).toHaveBeenLastCalledWith("matinee");
  });
  it("fits on load, extent and size changes, and recenters an offscreen selected marker", () => {
    render(shows);
    act(() => onLoad());
    expect(map.fitBounds).toHaveBeenCalledWith([[-77.413, 39.4], [-77.4, 39.414]], { padding: { left: 39, top: 39, right: 91, bottom: 91 }, maxZoom: 14.5, duration: 0 });
    render([...shows], "encore");
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    expect(map.jumpTo).not.toHaveBeenCalled();
    map.project.mockReturnValue({ x: 450, y: 100 });
    render(shows, "elsewhere");
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [-77.4, 39.4] });
    act(() => onResize());
    expect(map.fitBounds).toHaveBeenCalledTimes(2);
    render(shows.slice(0, 2), "matinee");
    expect(map.fitBounds).toHaveBeenLastCalledWith([[-77.413, 39.414], [-77.413, 39.414]], expect.objectContaining({ maxZoom: 14.5 }));
  });
  it("omits invalid points and preserves a recoverable failure alongside the agenda", () => {
    render([{ ...shows[0], geom: { lng: 0, lat: 0 } }]);
    expect(buttons()).toHaveLength(0);
    render(shows);
    act(() => onError({ error: new Error("Failed to initialize WebGL") }));
    expect(host.textContent).toContain("choose an event from the list");
    act(() => host.querySelector("button")!.click());
    act(() => { onLoad(); onZoom({ viewState: { zoom: 14 } }); });
    expect(buttons()).toHaveLength(2);
    act(() => { canvas.dispatchEvent(new Event("webglcontextlost")); });
    expect(host.textContent).toContain("Retry map");
  });
});

// @vitest-environment jsdom
import { act, type AnchorHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BottomNav from "./BottomNav";
import SideRail from "./SideRail";
import { cancelPrimaryTabResume, consumePrimaryTabResume, rememberPrimaryTab } from "@/lib/primary-tab-session";
import { setScope } from "@/lib/scope";
const state = vi.hoisted(() => ({ pathname: "/today", push: vi.fn(), prefetches: new Map<string, boolean | "auto" | undefined>() }));
vi.mock("next/navigation", () => ({ usePathname: () => state.pathname, useRouter: () => ({ push: state.push }) }));
vi.mock("next/link", () => ({ default: ({ prefetch, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { prefetch?: boolean | "auto" }) => { if (props.href) state.prefetches.set(props.href, prefetch); return <a {...props} />; } }));
vi.mock("@/lib/haptics", () => ({ haptic: vi.fn() }));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;
beforeEach(() => { state.pathname = "/today"; history.replaceState({}, "", "/today"); sessionStorage.clear(); cancelPrimaryTabResume(); state.push.mockReset(); state.prefetches.clear(); container=document.createElement("div"); document.body.append(container); root=createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); Reflect.deleteProperty(document,"startViewTransition"); vi.unstubAllGlobals(); setScope(null); });
const mount=async () => { await act(async () => root.render(<BottomNav />)); };
const link=(href:string) => container.querySelector<HTMLAnchorElement>(`a[href="${href}"]`)!;
const selected=() => [...container.querySelectorAll('[data-selected="true"]')].map(el => el.textContent?.trim());
const busy=() => container.querySelector('[aria-label="Primary"]')?.getAttribute("aria-busy");
describe("BottomNav destination truth", () => {
 it.each([
  ["/today", "Today", true],
  ["/today/tonight", "Today", true],
  ["/events", "Events", true],
  ["/events/calendar", "Events", true],
  ["/events/evening-concert", "Events", true],
  ["/map", "Map", false],
  ["/places/brewers-alley-frederick", "Map", false],
  ["/my-radius", "Saved", false],
 ] as const)("keeps the dock sizing tied to the selected tab on %s", async (pathname, label, guide) => {
  state.pathname = pathname;
  await mount();
  expect(selected()).toEqual([label]);
  expect(container.querySelector("[data-bottom-nav-shell]")?.hasAttribute("data-guide-dock")).toBe(guide);
 });

 it.each([["mobile", BottomNav], ["desktop", SideRail]] as const)("resumes %s tabs from the actual window URL while leaving modified links canonical", async (_name, Component) => {
  const nowUrl = "/today?in=brunswick";
  setScope("town:brunswick");
  rememberPrimaryTab(nowUrl, 612);
  // A shared map link names Frederick. The map shows it without adopting it,
  // so the shared area stays Brunswick.
  state.pathname = "/map"; history.replaceState({}, "", "/map?in=frederick&c=-77.4105%2C39.4143%2C13.40");
  await act(async () => root.render(<Component />));
  const modified = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, metaKey: true });
  let preventedBeforeFixture = true;
  document.addEventListener("click", event => { preventedBeforeFixture = event.defaultPrevented; event.preventDefault(); }, { once: true });
  await act(async () => link("/today").dispatchEvent(modified));
  expect(preventedBeforeFixture).toBe(false); expect(state.push).not.toHaveBeenCalled();
  expect(link("/today").getAttribute("href")).toBe("/today");
  await act(async () => link("/today").click());
  expect(state.push).toHaveBeenLastCalledWith(nowUrl, { scroll: false });
  expect(consumePrimaryTabResume(nowUrl)?.scrollY).toBe(612);
  state.pathname = "/today"; history.replaceState({}, "", nowUrl);
  await act(async () => root.render(<Component />));
  await act(async () => link("/map").click());
  // The area did not change while away, so the shared link's own view returns whole.
  expect(state.push).toHaveBeenLastCalledWith("/map?in=frederick&c=-77.4105%2C39.4143%2C13.40", { scroll: false });
  // Once the area changes, tab memory opens the new area and drops the old camera.
  await act(async () => { setScope("town:thurmont"); });
  await act(async () => link("/map").click());
  expect(state.push).toHaveBeenLastCalledWith("/map?in=thurmont", { scroll: false });
 });
 it.each([["mobile", BottomNav], ["desktop", SideRail]] as const)("does not redirect direct %s arrivals or reset the active root on reselect", async (_name, Component) => {
  rememberPrimaryTab("/my-radius?in=brunswick", 612);
  state.pathname = "/my-radius"; history.replaceState({}, "", "/my-radius?in=frederick");
  await act(async () => root.render(<Component />));
  expect(state.push).not.toHaveBeenCalled();
  const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
  await act(async () => link("/my-radius").dispatchEvent(click));
  expect(click.defaultPrevented).toBe(true); expect(state.push).not.toHaveBeenCalled();
  expect(window.location.search).toBe("?in=frederick");
 });
 it.each([["mobile", BottomNav], ["desktop", SideRail]] as const)("keeps only the current %s tab selected during a canceled touch", async (_name, Component) => {
  await act(async () => root.render(<Component />));
  await act(async () => link("/map").dispatchEvent(new MouseEvent("pointerdown", {bubbles:true,button:0})));
  expect(selected()).toEqual(["Today"]);
  expect(busy()).toBe("true");
  expect(link("/map").getAttribute("data-pending")).toBe("true");
  expect(link("/map").getAttribute("aria-current")).toBeNull();
  expect(link("/today").getAttribute("aria-current")).toBe("page");
  await act(async () => link("/map").dispatchEvent(new Event("pointercancel", {bubbles:true})));
  expect(selected()).toEqual(["Today"]); expect(busy()).toBe("false");
  expect(link("/map").getAttribute("data-pending")).toBe("false");
 });
 it.each([["mobile", BottomNav], ["desktop", SideRail]] as const)("releases a %s press that ends without a click", async (_name, Component) => {
  await act(async () => root.render(<Component />));
  const destination = link("/map");
  await act(async () => destination.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })));
  expect(busy()).toBe("true");
  await act(async () => destination.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, button: 0 })));
  expect(busy()).toBe("false");
  expect(destination.getAttribute("data-pending")).toBe("false");
  expect(state.push).not.toHaveBeenCalled();
 });
 it.each([["mobile", BottomNav], ["desktop", SideRail]] as const)("restores the %s tab position without starting a transition under reduced motion", async (_name, Component) => {
  const transition = vi.fn();
  Object.defineProperty(document, "startViewTransition", { configurable: true, value: transition });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" }));
  rememberPrimaryTab("/my-radius", 420);
  await act(async () => root.render(<Component />));
  await act(async () => link("/my-radius").click());
  expect(transition).not.toHaveBeenCalled();
  expect(state.push).toHaveBeenCalledWith("/my-radius", { scroll: false });
  expect(consumePrimaryTabResume("/my-radius")?.scrollY).toBe(420);
 });
 it("changes the selected tab only after the destination pathname commits", async () => {
  Object.defineProperty(document, "startViewTransition", { configurable:true, value:(callback:()=>void)=>callback() });
  await mount();
  await act(async () => link("/my-radius").click());
  expect(state.push).toHaveBeenCalledWith("/my-radius"); expect(selected()).toEqual(["Today"]);
  expect(link("/my-radius").getAttribute("data-pending")).toBe("true");
  state.pathname="/my-radius"; await mount();
  expect(selected()).toEqual(["Saved"]); expect(busy()).toBe("false");
  expect(link("/my-radius").getAttribute("data-pending")).toBe("false");
 });
 it.each([["mobile", BottomNav], ["desktop", SideRail]] as const)("clears a provisional %s drag-out while preserving a request after ordinary pointer exit", async (_name, Component) => {
  Object.defineProperty(document, "startViewTransition", { configurable:true, value:(callback:()=>void)=>callback() });
  await act(async () => root.render(<Component />));
  await act(async () => link("/map").dispatchEvent(new MouseEvent("pointerdown", {bubbles:true,button:0})));
  await act(async () => link("/map").dispatchEvent(new MouseEvent("pointerout", {bubbles:true,buttons:1,relatedTarget:document.body})));
  expect(link("/map").getAttribute("data-pending")).toBe("false");
  expect(state.push).not.toHaveBeenCalled();
  await act(async () => link("/map").click());
  await act(async () => link("/map").dispatchEvent(new MouseEvent("pointerout", {bubbles:true,buttons:0,relatedTarget:document.body})));
  expect(link("/map").getAttribute("data-pending")).toBe("true");
  expect(selected()).toEqual(["Today"]);
 });
 it.each([["mobile", BottomNav], ["desktop", SideRail]] as const)("keeps the current %s tab cold and respects the Events loading policy", async (_name, Component) => {
  Object.defineProperty(document, "startViewTransition", { configurable:true, value:(callback:()=>void)=>callback() });
  for (const pathname of ["/today", "/events", "/my-radius"]) {
   sessionStorage.clear(); cancelPrimaryTabResume(); history.replaceState({}, "", pathname);
   state.pathname=pathname; state.prefetches.clear();
   await act(async () => root.render(<Component />));
   expect(link(pathname).getAttribute("href")).toBe(pathname);
   expect(link(pathname).getAttribute("aria-current")).toBe("page");
   expect(state.prefetches.get(pathname)).toBe(false);
   for (const destination of ["/today", "/events", "/my-radius"].filter(href => href !== pathname)) expect(state.prefetches.get(destination)).toBe(pathname === "/events" ? false : "auto");
   expect(state.prefetches.get("/map")).toBe(false);
   const destination = pathname === "/my-radius" ? "/today" : "/my-radius";
   await act(async () => link(destination).click());
   expect(state.push).toHaveBeenLastCalledWith(destination);
  }
  state.pathname="/today/tonight"; state.prefetches.clear();
  await act(async () => root.render(<Component />));
  expect(state.prefetches.get("/today")).toBe("auto");
 });
 it.each([["mobile", BottomNav], ["desktop", SideRail]] as const)("keeps %s saved history on device during focus and a cancelled press", async (_name, Component) => {
  const read = vi.fn().mockResolvedValue({ ok: false });
  vi.stubGlobal("fetch", read);
  localStorage.setItem("fr:saved:v1", JSON.stringify([{ type: "place", id: "cafe-nola" }, { type: "event", id: "show" }]));
  try {
   await act(async () => root.render(<Component />));
   const tab = link("/my-radius");
   await act(async () => tab.focus());
   for (const type of ["pointerdown", "pointercancel"]) {
    await act(async () => tab.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0 })));
   }
   expect(read.mock.calls.map(([url]) => String(url)).filter(url => url.includes("/by-slugs"))).toEqual([]);
  } finally {
   localStorage.removeItem("fr:saved:v1");
  }
 });
 it.each([["mobile", BottomNav], ["desktop", SideRail]] as const)("warms only the intended %s destination from Events or Calendar", async (_name, Component) => {
  for (const pathname of ["/events", "/events/calendar"]) {
   state.pathname = pathname;
   history.replaceState({}, "", pathname);
   state.prefetches.clear();
   await act(async () => root.render(<Component />));
   for (const href of ["/today", "/my-radius", "/map", "/events"]) expect(state.prefetches.get(href)).toBe(false);
   await act(async () => link("/today").focus());
   expect(state.prefetches.get("/today")).toBe("auto");
   expect(state.prefetches.get("/my-radius")).toBe(false);
   await act(async () => link("/my-radius").dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })));
   expect(state.prefetches.get("/my-radius")).toBe("auto");
   expect(state.prefetches.get("/today")).toBe(false);
   await act(async () => link("/map").focus());
   expect(state.prefetches.get("/map")).toBe(false);
   state.pathname = "/my-radius";
   await act(async () => root.render(<Component />));
   expect(state.prefetches.get("/today")).toBe("auto");
  }
 });
 it.each([["mobile", BottomNav], ["desktop", SideRail]] as const)("keeps %s detail tabs navigable without automatically warming destinations", async (_name, Component) => {
  Object.defineProperty(document, "startViewTransition", { configurable:true, value:(callback:()=>void)=>callback() });
  for (const pathname of ["/events/evening-concert", "/places/brewers-alley-frederick"]) {
   state.pathname = pathname; state.prefetches.clear();
   await act(async () => root.render(<Component />));
   expect([...container.querySelectorAll('nav[aria-label="Primary"] a')].map(node => node.getAttribute("href"))).toEqual(["/today", "/map", "/events", "/my-radius"]);
   expect(container.querySelector('[aria-label="Primary"]')).not.toBeNull();
   expect([...state.prefetches.values()].every(value => value === false)).toBe(true);
   await act(async () => link("/map").click());
   expect(state.push).toHaveBeenLastCalledWith("/map");
  }
  state.pathname = "/events/calendar"; state.prefetches.clear();
  await act(async () => root.render(<Component />));
  expect(state.prefetches.get("/today")).toBe(false);
  expect(state.prefetches.get("/events")).toBe(false);
  await act(async () => link("/today").focus());
  expect(state.prefetches.get("/today")).toBe("auto");
  await act(async () => link("/events").dispatchEvent(new MouseEvent("pointerover", { bubbles: true })));
  expect(state.prefetches.get("/events")).toBe("auto");
  expect(state.prefetches.get("/today")).toBe(false);
  expect(state.prefetches.get("/map")).toBe(false);
 });

});

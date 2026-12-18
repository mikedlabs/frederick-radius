// @vitest-environment jsdom
import { act, createRef, useLayoutEffect, useState, type ComponentPropsWithoutRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SheetPanel } from "./SheetPanel";

vi.mock("next/navigation", () => ({ usePathname: () => window.location.pathname }));
vi.mock("@/lib/haptics", () => ({ haptic: vi.fn() }));
vi.mock("framer-motion", async () => {
  const { forwardRef, useEffect, useRef } = await import("react");
  return {
    // An immediate reduced-motion exit invokes the completion callback while
    // the parent can still unmount its dialog. Keep the real history hook.
    AnimatePresence: ({ children, onExitComplete }: { children: React.ReactNode; onExitComplete: () => void }) => {
      const present = useRef(Boolean(children));
      useEffect(() => {
        if (present.current && !children) onExitComplete();
        present.current = Boolean(children);
      }, [children, onExitComplete]);
      return children;
    },
    motion: {
      create: (Panel: typeof SheetPanel) =>
        forwardRef<HTMLDivElement, ComponentPropsWithoutRef<typeof SheetPanel>>(function MotionPanel(
          { children, leaveTo, tabIndex }, ref,
        ) {
          return <Panel ref={ref} leaveTo={leaveTo} tabIndex={tabIndex}>{children}</Panel>;
        }),
      button: forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<"button">>(function MotionButton({ children, onClick, className, style, tabIndex, "aria-label": label }, ref) {
        return <button ref={ref} onClick={onClick} className={className} style={style} tabIndex={tabIndex} aria-label={label}>{children}</button>;
      }),
    },
    // BottomSheet settles a released drag with animate(); no case here drags.
    animate: vi.fn(),
    useDragControls: () => ({ start: vi.fn() }), useMotionValue: () => 0,
    useTransform: () => 0, useReducedMotion: () => true,
  };
});

import BottomSheet from "./BottomSheet";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLDivElement, opener: HTMLAnchorElement, other: HTMLButtonElement;
let nextFrame = 0;
const frames = new Map<number, FrameRequestCallback>();
const origin = "/today?in=frederick&view=morning#today-saved";

beforeEach(() => {
  window.history.replaceState({}, "", origin);
  nextFrame = 0; frames.clear();
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { const id = ++nextFrame; frames.set(id, callback); return id; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.stubGlobal("scrollTo", vi.fn());
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{ width: 100, height: 44 }] as unknown as DOMRectList);
  opener = document.createElement("a"); opener.href = "/places/saved-cafe"; opener.setAttribute("aria-label", "View saved place: Saved cafe");
  other = document.createElement("button"); other.textContent = "Another action";
  host = document.createElement("div"); document.body.append(opener, other, host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren(); frames.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

async function mount(options: { focusReturnHref?: string; onClose?: () => void; ownHistory?: boolean } = {}) {
  const returnFocusRef = createRef<HTMLElement>(); returnFocusRef.current = opener;
  function Fixture() {
    const [present, setPresent] = useState(true);
    return present ? <BottomSheet present onClose={() => { options.onClose?.(); setPresent(false); }} ariaLabel="Saved cafe"
      historyLayerId={options.ownHistory ? undefined : "saved-cafe"} returnFocusRef={returnFocusRef} focusReturnHref={options.focusReturnHref}>
      {dismiss => <button onClick={dismiss}>Close details</button>}
    </BottomSheet> : null;
  }
  await act(async () => root.render(<Fixture />));
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
}
async function nativeBack() {
  await act(async () => {
    // The browser has traversed out of the temporary same-URL layer before
    // dispatching popstate. Keep that real hook/close/unmount sequence.
    window.history.replaceState({}, "", origin);
    window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
  });
  expect(document.querySelector('[role="dialog"]')).toBeNull();
}
async function paint() {
  await act(async () => {
    const callbacks = [...frames.values()]; frames.clear();
    callbacks.forEach(callback => callback(performance.now()));
  });
}

describe("reduced-motion sheet Back focus", () => {
  it("honors native Back on the opening commit of a cold place sheet", async () => {
    const returnFocusRef = createRef<HTMLElement>();
    returnFocusRef.current = opener;
    const closed = vi.fn();
    function ImmediateBack() {
      const [present, setPresent] = useState(true);
      useLayoutEffect(() => {
        // The fallback and loaded place share one same-URL entry. The browser
        // can return it as soon as the real dialog appears, before passive effects.
        expect(window.history.state?.__frederickRadiusLayer).toBe("cold-place");
        window.history.replaceState({}, "", origin);
        window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
      }, []);
      return present ? <BottomSheet present ariaLabel="Cold place" historyLayerId="cold-place" returnFocusRef={returnFocusRef}
        onClose={() => { closed(); setPresent(false); }}>{() => <h2>Place details</h2>}</BottomSheet> : null;
    }
    await act(async () => root.render(<ImmediateBack />));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(closed).toHaveBeenCalledTimes(1);
    await paint();
    expect(document.activeElement).toBe(opener);
  });

  it("waits for the closed layer to paint, survives parent unmount and verifies a later successful focus", async () => {
    await mount();
    const focus = vi.spyOn(opener, "focus").mockImplementationOnce(() => undefined);
    await nativeBack();
    expect(focus).not.toHaveBeenCalled();
    await paint(); expect(focus).toHaveBeenCalledTimes(1); expect(document.activeElement).not.toBe(opener);
    await paint(); expect(focus).toHaveBeenCalledTimes(2); expect(document.activeElement).toBe(opener);
    await paint(); expect(focus).toHaveBeenCalledTimes(2);
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(origin);
  });

  it("rechecks a successful first attempt after traversal cleanup resets focus", async () => {
    await mount(); const focus = vi.spyOn(opener, "focus"); await nativeBack();
    await paint(); expect(document.activeElement).toBe(opener);
    opener.blur(); // The retained native-Back diagnostic observed this cleanup.
    await paint(); expect(document.activeElement).toBe(opener); expect(focus).toHaveBeenCalledTimes(2);
    await paint(); expect(focus).toHaveBeenCalledTimes(2);
  });

  it("never steals a newer deliberate control focus", async () => {
    await mount(); const focus = vi.spyOn(opener, "focus"); await nativeBack();
    other.focus(); await paint(); await paint();
    expect(document.activeElement).toBe(other); expect(focus).not.toHaveBeenCalled();
  });

  it("stops retrying when a different control takes focus after the first attempt", async () => {
    await mount(); const focus = vi.spyOn(opener, "focus").mockImplementationOnce(() => undefined); await nativeBack();
    await paint(); other.focus(); await paint(); await paint();
    expect(document.activeElement).toBe(other); expect(focus).toHaveBeenCalledTimes(1);
  });

  it("does not restore into a new dialog or after leaving the exact browse location", async () => {
    await mount(); const focus = vi.spyOn(opener, "focus"); await nativeBack();
    const dialog = document.createElement("div"); dialog.setAttribute("role", "dialog"); document.body.append(dialog);
    await paint(); dialog.remove(); await paint(); expect(focus).not.toHaveBeenCalled();
    await mount(); await nativeBack(); window.history.replaceState({}, "", "/events?in=county");
    await paint(); await paint(); expect(focus).not.toHaveBeenCalled();
  });

  it("waits only the bounded frames for a temporarily inert equivalent trigger", async () => {
    await mount(); const focus = vi.spyOn(opener, "focus"); await nativeBack();
    opener.setAttribute("inert", ""); await paint(); expect(focus).not.toHaveBeenCalled();
    opener.removeAttribute("inert"); await paint(); expect(document.activeElement).toBe(opener);
    await paint(); expect(focus).toHaveBeenCalledTimes(1);
  });

  it("does not focus a permanently disabled or hidden trigger and stops after two retries", async () => {
    await mount(); const focus = vi.spyOn(opener, "focus"); await nativeBack();
    opener.setAttribute("aria-disabled", "true");
    await paint(); await paint(); await paint();
    opener.removeAttribute("aria-disabled"); await paint(); expect(focus).not.toHaveBeenCalled();
    // The history hook's two scroll frames have also settled; no timer loop.
    expect(frames.size).toBe(0);
  });

  it("preserves focus through an explicitly declared asynchronous caller-owned query close", async () => {
    const closed = "/pulse?in=brunswick&view=morning#source-status";
    window.history.replaceState({}, "", "/pulse?in=brunswick&view=morning&open=air#source-status");
    await mount({ focusReturnHref: closed, ownHistory: true, onClose: () => {
      window.requestAnimationFrame(() => {
        window.history.replaceState({}, "", closed);
        window.dispatchEvent(new PopStateEvent("popstate"));
        opener.blur(); // The caller's asynchronous Back completes after exit.
      });
    } });
    const focus = vi.spyOn(opener, "focus");
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(focus).not.toHaveBeenCalled();
    await paint(); expect(window.location.pathname + window.location.search + window.location.hash).toBe(closed);
    expect(focus).not.toHaveBeenCalled(); // No return on the pending open URL.
    await paint(); expect(document.activeElement).toBe(opener); await paint();
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it("does not focus early or wait indefinitely for a caller-owned close", async () => {
    window.history.replaceState({}, "", "/pulse?in=brunswick&open=air#source-status");
    await mount({ focusReturnHref: "/pulse?in=brunswick#source-status", ownHistory: true });
    const focus = vi.spyOn(opener, "focus");
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    await paint(); await paint(); await paint();
    window.history.replaceState({}, "", "/pulse?in=brunswick#source-status");
    await paint(); expect(focus).not.toHaveBeenCalled(); expect(frames.size).toBe(0);
  });

  it.each(["/pulse?in=county#source-status", "/pulse?in=brunswick#other-section", "/events?in=brunswick#source-status"])(
    "rejects unrelated close navigation to %s even with one declared destination", async destination => {
      window.history.replaceState({}, "", "/pulse?in=brunswick&open=air#source-status");
      await mount({ focusReturnHref: "/pulse?in=brunswick#source-status", ownHistory: true });
      const focus = vi.spyOn(opener, "focus");
      await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
      window.history.replaceState({}, "", destination);
      await paint(); await paint(); expect(focus).not.toHaveBeenCalled();
    },
  );

  it.each(["https://elsewhere.invalid/pulse?in=brunswick", "/events?in=brunswick", "http://["])(
    "never admits an unsafe or different-path declaration %s", async focusReturnHref => {
      window.history.replaceState({}, "", "/pulse?in=brunswick&open=air");
      await mount({ focusReturnHref, ownHistory: true });
      const focus = vi.spyOn(opener, "focus");
      await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
      window.history.replaceState({}, "", focusReturnHref.startsWith("/events") ? focusReturnHref : "/pulse?in=brunswick");
      await paint(); await paint(); expect(focus).not.toHaveBeenCalled();
    },
  );
});

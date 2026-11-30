// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BRAND } from "./brand";
import {
  APPEARANCE_BOOTSTRAP, APPEARANCE_KEY, applyAppearance, getAppearance, readSavedAppearance, restoreSavedAppearance,
  subscribeAppearance,
} from "./appearance";

beforeEach(() => {
  window.localStorage.clear();
  delete document.documentElement.dataset.appearance;
  document.head.innerHTML = '<meta name="theme-color" content="initial">';
});
afterEach(() => { vi.restoreAllMocks(); });

describe("explicit product appearance", () => {
  it("starts in Obsidian Studio Dark without consulting the operating system", () => {
    window.matchMedia = vi.fn(() => ({ matches: false })) as unknown as typeof window.matchMedia;
    window.eval(APPEARANCE_BOOTSTRAP);
    expect(getAppearance()).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(window.matchMedia).not.toHaveBeenCalled();
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(BRAND.colors.darkCanvas);
  });
  it("restores only an explicit saved light choice before hydration", () => {
    window.localStorage.setItem(APPEARANCE_KEY, "light");
    window.eval(APPEARANCE_BOOTSTRAP);
    expect(getAppearance()).toBe("light");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(BRAND.colors.daylightCanvas);
    window.localStorage.setItem(APPEARANCE_KEY, "unexpected");
    window.eval(APPEARANCE_BOOTSTRAP);
    expect(getAppearance()).toBe("dark");
  });
  it("keeps the control, native chrome and storage in the same selected appearance", () => {
    const notify = vi.fn();
    const unsubscribe = subscribeAppearance(notify);
    applyAppearance("light");
    expect(getAppearance()).toBe("light");
    expect(window.localStorage.getItem(APPEARANCE_KEY)).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(BRAND.colors.daylightCanvas);
    expect(notify).toHaveBeenCalledOnce();
    window.dispatchEvent(new StorageEvent("storage", { key: APPEARANCE_KEY, newValue: "dark" }));
    expect(getAppearance()).toBe("dark");
    expect(notify).toHaveBeenCalledTimes(2);
    unsubscribe();
    applyAppearance("light");
    expect(notify).toHaveBeenCalledTimes(2);
  });
  it("keeps switching usable when browser storage is blocked", () => {
    vi.spyOn(window.Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(() => applyAppearance("light")).not.toThrow();
    expect(getAppearance()).toBe("light");
    vi.spyOn(window.Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(() => window.eval(APPEARANCE_BOOTSTRAP)).not.toThrow();
    expect(getAppearance()).toBe("dark");
  });
  it("restores a saved light choice on a client-built shell where the bootstrap never ran", () => {
    window.localStorage.setItem(APPEARANCE_KEY, "light");
    document.documentElement.dataset.appearance = "dark";
    const notify = vi.fn();
    const unsubscribe = subscribeAppearance(notify);
    restoreSavedAppearance();
    expect(getAppearance()).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(BRAND.colors.daylightCanvas);
    expect(notify).toHaveBeenCalledOnce();
    restoreSavedAppearance();
    expect(notify).toHaveBeenCalledOnce();
    unsubscribe();
  });
  it("reads dark when nothing is saved or storage is blocked", () => {
    expect(readSavedAppearance()).toBe("dark");
    vi.spyOn(window.Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(readSavedAppearance()).toBe("dark");
    expect(() => restoreSavedAppearance()).not.toThrow();
  });
});

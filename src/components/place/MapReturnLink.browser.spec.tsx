// @vitest-environment jsdom
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BROWSE_SCROLL_RETURN_KEY, consumeBrowseScrollReturn } from "@/lib/browse-scroll-return";
import MapReturnLink from "./MapReturnLink";

const navigation = vi.hoisted(() => ({ returnTo: "/today?in=frederick" as string | null, pathname: "/events/concert" }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.pathname, useSearchParams: () => new URLSearchParams(navigation.returnTo ? { returnTo: navigation.returnTo } : {}) }));
vi.mock("next/link", () => ({
  default: ({ href, prefetch, ...rest }: Omit<ComponentProps<"a">, "href"> & { href: string; prefetch?: boolean }) =>
    <a href={href} data-client-return={String(prefetch === false)} {...rest} />,
}));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  navigation.returnTo = "/today?in=frederick";
  navigation.pathname = "/events/concert";
  window.sessionStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  // Keep JSDOM from attempting the document navigation after React handles
  // the ordinary click. This listener observes default prevention afterwards.
  host.addEventListener("click", (event) => event.preventDefault());
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); window.sessionStorage.clear(); });
async function render() { await act(async () => root.render(<MapReturnLink />)); }
async function click(options: MouseEventInit = {}) {
  await act(async () => host.querySelector("a")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...options })));
}

describe("explicit listing Back action", () => {
  it("keeps the safe document link and marks its exact listing scroll return", async () => {
    await render();
    expect(host.querySelector("a")?.getAttribute("href")).toBe(navigation.returnTo);
    expect(host.textContent).toBe("Back to Today");
    await click();
    expect(consumeBrowseScrollReturn(navigation.returnTo)).toBe(true);
    expect(consumeBrowseScrollReturn(navigation.returnTo)).toBe(false);
  });

  it("keeps a selected linked Events map in the same document and preserves the exact occurrence href", async () => {
    navigation.returnTo = "/events?in=thurmont&free=true#events-map=concert%40%402026-12-12T19%3A00%3A00.000Z";
    await render();
    const link = host.querySelector("a")!;
    expect(link.getAttribute("data-client-return")).toBe("true");
    expect(link.getAttribute("href")).toBe(navigation.returnTo);
    expect(link.textContent).toBe("Back to events");
    await click();
    expect(consumeBrowseScrollReturn(navigation.returnTo)).toBe(true);
  });

  it.each([
    ["/places/the-hall", "/events#events-map"],
    ["/events/concert", "/map?event=concert#events-map"],
    ["/events/concert", "/events?free=true"],
    ["/events/concert", "/events#events-map=wrong"],
    ["/events/concert", "/events#events-heading"],
  ])("retains the ordinary document return from %s to %s", async (pathname, href) => {
    navigation.pathname = pathname;
    navigation.returnTo = href;
    await render();
    const link = host.querySelector("a")!;
    expect(link.getAttribute("href")).toBe(href);
    expect(link.hasAttribute("data-client-return")).toBe(false);
  });

  it.each([{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }])("does not leave a same-tab scroll instruction for modified clicks: %j", async (options) => {
    await render();
    await click(options);
    expect(window.sessionStorage.getItem(BROWSE_SCROLL_RETURN_KEY)).toBeNull();
  });

  it("does not replace the safe href or mark arbitrary external history", async () => {
    navigation.returnTo = "https://outside.example/events";
    await render();
    expect(host.querySelector("a")).toBeNull();
    expect(window.sessionStorage.getItem(BROWSE_SCROLL_RETURN_KEY)).toBeNull();
  });
});

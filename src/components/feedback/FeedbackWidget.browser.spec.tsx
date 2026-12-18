// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OPEN_FEEDBACK_EVENT } from "@/lib/feedback-ui";

import FeedbackWidget, { FEEDBACK_TRIGGER_DISPLAY_CLASS } from "./FeedbackWidget";

vi.mock("next/navigation", () => ({
  usePathname: () => window.location.pathname,
}));

vi.mock("@/lib/track", () => ({
  track: vi.fn(),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

// The sheet checks the browser URL against the router when it opens.
beforeEach(() => {
  const previousHref = window.location.href;
  const previousState = window.history.state;
  window.history.replaceState(previousState, "", "/food-trucks");
  return () => window.history.replaceState(previousState, "", previousHref);
});

describe("FeedbackWidget public reporting", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    window.sessionStorage.clear();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(FeedbackWidget));
    });
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await act(async () => root.unmount());
    container.remove();
    document.body.querySelectorAll('[role="dialog"]').forEach((node) => node.remove());
  });

  it("renders the same floating control on every route, shown only beside the desktop rail", async () => {
    expect(document.cookie).not.toContain("fr_who");
    const rendered: Array<string | null> = [];
    for (const page of ["/today", "/parking", "/map", "/events", "/my-radius", "/food-trucks", "/places/baker-park-frederick"]) {
      window.history.replaceState(window.history.state, "", page);
      await act(async () => {
        root.render(createElement(FeedbackWidget));
      });
      const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="Send feedback"]');
      expect(trigger, page).not.toBeNull();
      // Hidden below lg, where it covered the map's location action and rows
      // of Saved and Events. jsdom applies no stylesheet, so read the classes.
      expect(FEEDBACK_TRIGGER_DISPLAY_CLASS).toBe("hidden lg:inline-flex");
      expect(trigger!.classList.contains("hidden"), page).toBe(true);
      expect(trigger!.classList.contains("lg:inline-flex"), page).toBe(true);
      expect(trigger!.classList.contains("inline-flex"), page).toBe(false);
      rendered.push(trigger!.outerHTML);
    }
    // No route moves or restyles it, the map included.
    expect(new Set(rendered).size).toBe(1);
  });

  it("opens the one generic form from an inline page request", async () => {
    await act(async () => {
      window.dispatchEvent(new CustomEvent(OPEN_FEEDBACK_EVENT));
    });

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog?.getAttribute("aria-label")).toBe("Send feedback");
    expect(dialog?.textContent).toContain("Email, if you want a reply");
    expect(dialog?.querySelectorAll('button[aria-pressed]').length).toBe(0);
  });

  it("ignores category detail from a retired page and stays generic", async () => {
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent(OPEN_FEEDBACK_EVENT, {
          detail: { fairIssue: "map_wrong", fairContext: "Gate 3" },
        }),
      );
    });

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog?.getAttribute("aria-label")).toBe("Send feedback");
    expect(dialog?.textContent).not.toContain("Gate 3");
    expect(dialog?.textContent).not.toContain("What should we fix?");
    expect(dialog?.querySelectorAll('button[aria-pressed]').length).toBe(0);
  });

  it("keeps the floating trigger available on a public surface", () => {
    expect(
      container.querySelector('button[aria-label="Send feedback"]'),
    ).not.toBeNull();
  });

  describe("drafts and pending sends", () => {
    const post = vi.fn<() => Promise<Response>>();
    let respond: (response: Response) => void;
    const note = "The stop moved.";
    const address = "visitor@example.com";
    const message = () => document.querySelector<HTMLTextAreaElement>('[role="dialog"] textarea')!;
    const email = () => document.querySelector<HTMLInputElement>('[role="dialog"] input[type="email"]')!;
    const action = () => document.querySelector<HTMLButtonElement>('[role="dialog"] footer button')!;

    beforeEach(() => {
      post.mockReset().mockReturnValue(new Promise<Response>(resolve => { respond = resolve; }));
      vi.stubGlobal("fetch", post);
    });

    async function finish(status = 200) {
      const body = status === 200 ? { ok: true } : { ok: false, error: "feedback-storage-unavailable" };
      await act(async () => { respond(Response.json(body, { status })); });
    }

    async function open(via: "menu" | "floating" = "menu") {
      await act(async () => {
        if (via === "menu") window.dispatchEvent(new CustomEvent(OPEN_FEEDBACK_EVENT));
        else container.querySelector<HTMLButtonElement>("[data-feedback-trigger]")!.click();
      });
    }

    const waitForClose = () => vi.waitFor(() => {
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(container.querySelector("[data-feedback-trigger]")).not.toBeNull();
    }, { timeout: 4000 });

    async function dismiss() {
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      await waitForClose();
    }

    function fill(field: HTMLTextAreaElement | HTMLInputElement, value: string) {
      const prototype = field instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }

    async function draft(send = true) {
      await open();
      await act(async () => { fill(message(), note); fill(email(), address); });
      if (!send) return;
      await act(async () => action().click());
      expect(post).toHaveBeenCalledTimes(1);
    }

    function expectFresh() {
      expect(message().value).toBe("");
      expect(email().value).toBe("");
      expect(message().readOnly).toBe(false);
      expect(action().disabled).toBe(true);
    }

    it.each(["menu", "floating"] as const)("reopens a locked pending note from the %s without resending", async via => {
      await draft();
      await dismiss();
      await open(via);
      expect(message().value).toBe(note);
      expect(email().value).toBe(address);
      expect(message().readOnly).toBe(true);
      expect(email().readOnly).toBe(true);
      expect(action().disabled).toBe(true);
      expect(action().textContent).toContain("Sending");
      await act(async () => action().click());
      await finish();
      expect(post).toHaveBeenCalledTimes(1);
      expect(action().textContent).toBe("Done");
    });

    it("restores an editable note and retry after a failure while closed", async () => {
      await draft();
      await dismiss();
      await finish(503);
      await open();
      expect(message().value).toBe(note);
      expect(email().value).toBe(address);
      expect(message().readOnly).toBe(false);
      expect(email().readOnly).toBe(false);
      expect(document.querySelector('[role="dialog"] [role="status"]')?.textContent).toContain("couldn't save");
      expect(action().disabled).toBe(false);
      post.mockResolvedValueOnce(Response.json({ ok: true }));
      await act(async () => action().click());
      expect(post).toHaveBeenCalledTimes(2);
      expect(action().textContent).toBe("Done");
    });

    it("keeps a visible failure through dismissal until the visitor discards the note", async () => {
      await draft();
      await finish(503);
      expect(document.querySelector('[role="dialog"] [role="status"]')?.textContent).toContain("couldn't save");
      await dismiss();
      await open("floating");
      expect(message().value).toBe(note);
      expect(email().value).toBe(address);
      expect(action().disabled).toBe(false);
      const discard = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'))
        .find(button => button.textContent === "Discard note");
      await act(async () => discard!.click());
      await waitForClose();
      await open();
      expectFresh();
      expect(document.querySelector('[role="dialog"] [role="status"]')).toBeNull();
      expect(post).toHaveBeenCalledTimes(1);
    });

    it("keeps the draft when an OK HTTP response contains no storage receipt", async () => {
      await draft();
      await act(async () => respond(new Response("not a receipt", { status: 200 })));
      expect(message().value).toBe(note);
      expect(email().value).toBe(address);
      expect(message().readOnly).toBe(false);
      expect(action().disabled).toBe(false);
      expect(document.querySelector('[role="dialog"] [role="status"]')?.textContent).toContain("confirm delivery");
    });

    it("returns the draft to the visitor after a network timeout without resending", async () => {
      post.mockRejectedValueOnce(new DOMException("Timed out", "TimeoutError"));
      await draft();
      expect(message().value).toBe(note);
      expect(email().value).toBe(address);
      expect(action().disabled).toBe(false);
      expect(post).toHaveBeenCalledTimes(1);
      expect(document.querySelector('[role="dialog"] [role="status"]')?.textContent).toContain("confirm delivery");
    });

    it("shows a success received while closed once, then clears after Done", async () => {
      await draft();
      await dismiss();
      await finish();
      await open("floating");
      expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Thanks. We have your note.");
      expect(action().textContent).toBe("Done");
      await act(async () => action().click());
      await waitForClose();
      await open();
      expectFresh();
      expect(post).toHaveBeenCalledTimes(1);
    });

    it("clears an unsent note even when immediately reopened from the floating button", async () => {
      await draft(false);
      await dismiss();
      await open("floating");
      expectFresh();
      expect(post).not.toHaveBeenCalled();
    });

    it.each([[200, "New page, new note."], [503, ""]] as const)("ignores a late %i response after navigating to another page", async (status, next) => {
      await draft();
      window.history.replaceState(window.history.state, "", "/events");
      await act(async () => root.render(createElement(FeedbackWidget)));
      await waitForClose();
      await open();
      expectFresh();
      if (next) await act(async () => fill(message(), next));
      await finish(status);
      expect(message().value).toBe(next);
      expect(email().value).toBe("");
      expect(message().readOnly).toBe(false);
      expect(action().disabled).toBe(!next);
      expect(document.querySelector('[role="dialog"] [role="status"]')).toBeNull();
      expect(post).toHaveBeenCalledTimes(1);
    });
  });
});

/**
 * The floating trigger steps aside for its own sheet, so it is gone by the
 * time the sheet records what was focused. Closing used to drop focus on
 * <body>, at the top of a long page.
 */
describe("FeedbackWidget focus return", () => {
  let container: HTMLDivElement;
  let root: Root;
  let inPage: HTMLButtonElement;

  const floatingTrigger = () =>
    document.body.querySelector<HTMLButtonElement>('button[aria-label="Send feedback"]');
  const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]');

  async function closeWithEscape() {
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    // The sheet leaves on its own exit animation, then hands focus back.
    await vi.waitFor(() => expect(dialog()).toBeNull(), { timeout: 4000 });
  }

  beforeEach(async () => {
    window.sessionStorage.clear();
    // jsdom lays nothing out; the sheet only returns focus to a visible control.
    vi.spyOn(HTMLElement.prototype, "getClientRects")
      .mockReturnValue([{ width: 44, height: 44 }] as unknown as DOMRectList);
    // The food-truck board's own report button opens the same sheet by event.
    inPage = document.createElement("button");
    inPage.textContent = "Report a missing truck or wrong stop";
    inPage.addEventListener("click", () => window.dispatchEvent(new CustomEvent(OPEN_FEEDBACK_EVENT)));
    container = document.createElement("div");
    document.body.append(inPage, container);
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(FeedbackWidget));
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    inPage.remove();
    document.body.querySelectorAll('[role="dialog"]').forEach((node) => node.remove());
    vi.restoreAllMocks();
  });

  it("returns focus to the floating trigger after it reappears", async () => {
    const trigger = floatingTrigger();
    expect(trigger).not.toBeNull();
    trigger!.focus();
    await act(async () => trigger!.click());
    expect(dialog()?.getAttribute("aria-label")).toBe("Send feedback");
    // The trigger unmounted in the commit that opened its sheet.
    expect(trigger!.isConnected).toBe(false);

    await closeWithEscape();
    await vi.waitFor(() => {
      expect(floatingTrigger()).not.toBeNull();
      expect(document.activeElement).toBe(floatingTrigger());
    }, { timeout: 2000 });
  });

  it("returns focus to the in-page button even after an earlier floating open", async () => {
    const trigger = floatingTrigger()!;
    trigger.focus();
    await act(async () => trigger.click());
    await closeWithEscape();
    await vi.waitFor(() => expect(document.activeElement).toBe(floatingTrigger()), { timeout: 2000 });

    // An event-driven open must forget the floating trigger it remembered.
    inPage.focus();
    await act(async () => inPage.click());
    await vi.waitFor(() => {
      expect(dialog()?.getAttribute("aria-label")).toBe("Send feedback");
    }, { timeout: 2000 });
    await closeWithEscape();
    await vi.waitFor(() => expect(document.activeElement).toBe(inPage), { timeout: 2000 });
    expect(floatingTrigger()).not.toBeNull();
  });
});

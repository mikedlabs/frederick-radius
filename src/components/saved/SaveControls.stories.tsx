import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { toast } from "sonner";
import AppToaster from "@/components/ui/AppToaster";
import { resetFollowsSyncFlag, useFollowedSlugs, type FollowedSlugsBootstrap } from "@/hooks/useFollows";
import { useMounted } from "@/hooks/useSaved";
import type { PlaceCardData } from "@/lib/loaders/places";
import MyRadiusButton from "@/components/place/MyRadiusButton";
import SaveButton from "./SaveButton";
import SavedWallet from "./SavedWallet";
import SavedEventWallet from "./SavedEventWallet";
import type { Event } from "@/data/events";

const SLUG = "workshop-stop";
const KEY = "fr:saved:v1";
const place = { slug: SLUG, name: "Workshop stop", category: "restaurant", municipality: "frederick", geom: { lat: 39.4, lng: -77.4 }, open_status: { state: "unknown" } } as unknown as PlaceCardData;
let sequence = 0;
let bootstrap: FollowedSlugsBootstrap = { user: null, slugs: [] };
let finish: (ok: boolean) => Promise<void> = async () => {};

function sample(saved = false) {
  toast.dismiss();
  resetFollowsSyncFlag();
  const originalFetch = window.fetch;
  const originalSaved = localStorage.getItem(KEY);
  localStorage.setItem(KEY, "[]");
  const slugs = new Set(saved ? [SLUG] : []);
  bootstrap = { user: { id: `save-workshop-${++sequence}`, email: null }, slugs: [...slugs] };
  let pending: { desired: boolean; resolve: (response: Response) => void } | null = null;
  const fixtureFetch: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, window.location.href);
    if (url.pathname === "/api/auth/me") return Response.json({ user: bootstrap.user });
    if (url.pathname === "/api/follows") {
      if (!init?.method) return Response.json({ slugs: [...slugs] });
      return new Promise<Response>((resolve) => { pending = { desired: init.method === "POST", resolve }; });
    }
    // Fixtures never send activity, topic, or other component side channels.
    return Response.json({});
  };
  window.fetch = fixtureFetch;
  finish = async (ok) => {
    await waitFor(() => expect(pending).not.toBeNull());
    const request = pending!; pending = null;
    if (ok) { if (request.desired) slugs.add(SLUG); else slugs.delete(SLUG); }
    request.resolve(new Response(null, { status: ok ? 200 : 503 }));
  };
  return async () => {
    if (pending) {
      const priorToastIds = new Set(toast.getHistory().map((entry) => entry.id));
      const failureTitle = pending.desired ? "Could not save this item" : "Could not remove from Saved";
      await finish(false);
      // Pending stories retain their visible state until teardown. Await the
      // consumer's settled failure before dismissing it so the next story
      // cannot replay a late notification from this request.
      await waitFor(() => expect(toast.getHistory().some((entry) =>
        !priorToastIds.has(entry.id) && "type" in entry && "title" in entry
        && entry.type === "error" && entry.title === failureTitle,
      )).toBe(true));
    }
    await Promise.resolve();
    resetFollowsSyncFlag();
    if (window.fetch === fixtureFetch) window.fetch = originalFetch;
    if (originalSaved === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, originalSaved);
    finish = async () => {};
    toast.dismiss();
  };
}

function SaveControls() {
  const { slugs } = useFollowedSlugs(bootstrap);
  // Commit the fixture account before mounting unbootstrapped readers, as in
  // the real-hook persistence harness. This story exercises settled identity.
  const bootstrapCommitted = useMounted();
  if (!bootstrapCommitted) return null;
  return <div data-app-primary-tab="/my-radius" className="space-y-4 p-4">
    <div className="flex items-center gap-4">
      <SaveButton refType="place" refId={SLUG} label="Save Workshop stop" barLabel="Save" />
      <MyRadiusButton slug={SLUG} name="Workshop stop" />
    </div>
    <output aria-label="Confirmed saved places">{slugs.has(SLUG) ? "Workshop stop" : "No saved places"}</output>
    <SavedWallet places={slugs.has(SLUG) ? [place] : []} openSlug={SLUG} />
    <AppToaster />
  </div>;
}
const meta = { title: "Saved/Confirmed save controls", component: SaveControls, tags: ["autodocs"] } satisfies Meta<typeof SaveControls>;
export default meta;
type Story = StoryObj<typeof meta>;
async function confirmedControls(canvasElement: HTMLElement, saved: boolean) {
  const canvas = within(canvasElement);
  await waitFor(() => {
    const controls = saved ? [
      canvas.getByRole("button", { name: "Remove Workshop stop from Saved" }),
      canvas.getByRole("button", { name: "Saved. Tap to remove Workshop stop" }),
    ] : canvas.getAllByRole("button", { name: "Save Workshop stop" });
    expect(controls).toHaveLength(2);
    for (const control of controls) {
      expect(control).toHaveAttribute("aria-pressed", String(saved));
      expect(control).toBeEnabled();
    }
  });
  return canvas;
}
async function beginSave(canvasElement: HTMLElement) {
  const canvas = await confirmedControls(canvasElement, false);
  const control = await canvas.findAllByRole("button", { name: "Save Workshop stop" });
  await userEvent.click(control[0]);
  await waitFor(() => expect(canvas.getAllByRole("button", { name: "Saving Workshop stop" })).toHaveLength(2));
  for (const button of canvas.getAllByRole("button", { name: "Saving Workshop stop" })) {
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect(button).toBeDisabled();
  }
  await expect(canvas.getByLabelText("Confirmed saved places")).toHaveTextContent("No saved places");
  return canvas;
}

function PassiveSaveControls() {
  const { slugs } = useFollowedSlugs(bootstrap, { importLocalSavesOnMount: false });
  const ready = useMounted();
  if (!ready) return null;
  return <div className="space-y-4 p-4">
    <SaveButton refType="place" refId={SLUG} label="Save Workshop stop" barLabel="Save" importLocalSavesOnMount={false} />
    <output aria-label="Confirmed saved places">{slugs.has(SLUG) ? "Workshop stop" : "No saved places"}</output>
    <AppToaster />
  </div>;
}

export const PassiveArrivalStillAllowsSave: Story = {
  beforeEach: () => sample(), render: () => <PassiveSaveControls />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const save = await canvas.findByRole("button", { name: "Save Workshop stop" });
    await waitFor(() => expect(save).toBeEnabled());
    await expect(save).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(save);
    await waitFor(() => expect(canvas.getByRole("button", { name: "Saving Workshop stop" })).toBeDisabled());
    await finish(true);
    await waitFor(() => expect(canvas.getByRole("button", { name: "Remove Workshop stop from Saved" })).toHaveAttribute("aria-pressed", "true"));
    await expect(canvas.getByLabelText("Confirmed saved places")).toHaveTextContent("Workshop stop");
  },
};

export const Unsaved: Story = { beforeEach: () => sample(), play: async ({ canvasElement }) => { await confirmedControls(canvasElement, false); } };
export const PendingSave: Story = { beforeEach: () => sample(), play: async ({ canvasElement }) => { await beginSave(canvasElement); } };
export const ConfirmedSave: Story = { beforeEach: () => sample(), play: async ({ canvasElement }) => {
  const canvas = await beginSave(canvasElement); await finish(true);
  await waitFor(() => expect(canvas.getByLabelText("Confirmed saved places")).toHaveTextContent("Workshop stop"));
  await confirmedControls(canvasElement, true);
} };
export const ConfirmedSaveMotion: Story = {
  // The toolbar's duration clamp must not conceal the native media query.
  globals: { motion: "full" },
  beforeEach: () => sample(),
  play: async ({ canvasElement }) => {
    const canvas = await beginSave(canvasElement);
    let feedback: { reduced: boolean; names: string[]; animations: number[] } | undefined;
    const capture = () => {
      if (feedback) return;
      const control = canvasElement.querySelector('[data-save-ref="place:workshop-stop"]');
      const pop = control?.querySelector(".save-pop");
      const ring = control?.querySelector(".save-ring");
      if (control?.getAttribute("aria-pressed") !== "true" || !pop || !ring) return;
      feedback = {
        reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        names: [pop, ring].map((element) => getComputedStyle(element).animationName),
        animations: [pop, ring].map((element) => element.getAnimations().length),
      };
    };
    // Observe the real confirmed commit before its 520ms celebration ends.
    const observer = new MutationObserver(capture);
    observer.observe(canvasElement, { attributes: true, childList: true, subtree: true });
    try {
      await finish(true);
      await waitFor(() => expect(feedback).toBeDefined());
      const actual = feedback!;
      await expect(actual.names).toEqual(actual.reduced ? ["none", "none"] : ["save-pop-kf", "save-ring-kf"]);
      if (actual.reduced) await expect(actual.animations).toEqual([0, 0]);
      else for (const count of actual.animations) await expect(count).toBeGreaterThan(0);
      await expect(canvas.getByLabelText("Confirmed saved places")).toHaveTextContent("Workshop stop");
      await confirmedControls(canvasElement, true);
      await waitFor(() => expect(within(document.body).getByText("Your saved list starts here", { exact: true })).toBeVisible());
    } finally {
      observer.disconnect();
    }
  },
};
export const FailedSave: Story = { beforeEach: () => sample(), play: async ({ canvasElement }) => {
  const canvas = await beginSave(canvasElement); await finish(false);
  await confirmedControls(canvasElement, false);
  await expect(canvas.getByLabelText("Confirmed saved places")).toHaveTextContent("No saved places");
  await waitFor(() => expect(within(document.body).getByText("Could not save this item")).toBeVisible());
} };
export const PendingRemoval: Story = { beforeEach: () => sample(true), play: async ({ canvasElement }) => {
  const canvas = await confirmedControls(canvasElement, true);
  await userEvent.click(await canvas.findByRole("button", { name: "Remove Workshop stop from saved" }));
  await waitFor(() => expect(canvas.getByRole("button", { name: "Remove Workshop stop from saved" })).toBeDisabled());
  await expect(canvas.getByLabelText("Confirmed saved places")).toHaveTextContent("Workshop stop");
  await expect(canvas.getAllByRole("button", { name: "Removing Workshop stop" })).toHaveLength(2);
  for (const button of canvas.getAllByRole("button", { name: "Removing Workshop stop" })) await expect(button).toHaveAttribute("aria-pressed", "true");
} };
export const FailedRemoval: Story = { beforeEach: () => sample(true), play: async ({ canvasElement }) => {
  const canvas = await confirmedControls(canvasElement, true);
  await userEvent.click(await canvas.findByRole("button", { name: "Remove Workshop stop from saved" })); await finish(false);
  await waitFor(() => expect(canvas.getByRole("button", { name: "Remove Workshop stop from saved" })).toBeEnabled());
  await expect(canvas.getByLabelText("Confirmed saved places")).toHaveTextContent("Workshop stop");
  await confirmedControls(canvasElement, true);
  await waitFor(() => expect(within(document.body).getByText("Could not remove from Saved")).toBeVisible());
} };
/** The Saved tab is where a slip of the thumb used to delete a place with no
 *  acknowledgement. The toast names it, and Undo still works after the card
 *  that raised it has left the deck. */
export const WalletRemovalOffersUndo: Story = { beforeEach: () => sample(true), play: async ({ canvasElement }) => {
  const canvas = await confirmedControls(canvasElement, true);
  const remove = await canvas.findByRole("button", { name: "Remove Workshop stop from saved" });
  remove.focus();
  await userEvent.click(remove); await finish(true);
  await waitFor(() => expect(canvas.queryByRole("list", { name: "Saved places, as a card wallet" })).toBeNull());
  await expect(canvas.getByLabelText("Confirmed saved places")).toHaveTextContent("No saved places");
  const body = within(document.body);
  const message = await body.findByText("Removed from Saved · Workshop stop", { exact: true });
  const undo = within(message.closest<HTMLElement>("[data-sonner-toast]")!).getByRole("button", { name: "Undo" });
  await expect(undo.getBoundingClientRect().height).toBe(32);
  await userEvent.click(undo); await finish(true);
  await waitFor(() => expect(canvas.getByLabelText("Confirmed saved places")).toHaveTextContent("Workshop stop"));
  await expect(canvas.getByRole("list", { name: "Saved places, as a card wallet" })).toBeVisible();
  await confirmedControls(canvasElement, true);
} };
export const ConfirmedRemoval: Story = { beforeEach: () => sample(true), play: async ({ canvasElement }) => {
  const canvas = await confirmedControls(canvasElement, true);
  await userEvent.click(await canvas.findByRole("button", { name: "Remove Workshop stop from saved" })); await finish(true);
  await waitFor(() => expect(canvas.getByLabelText("Confirmed saved places")).toHaveTextContent("No saved places"));
  await expect(canvas.queryByRole("list", { name: "Saved places, as a card wallet" })).toBeNull();
  await confirmedControls(canvasElement, false);
} };
/** The raised ledger prints the stored street address under the hours, whole.
 *  At 320px this one is longer than the card, so it wraps instead of clipping. */
export const RaisedPlaceLedgerShowsAddress: Story = {
  globals: { viewport: { value: "radiusMobileNarrow", isRotated: false } },
  beforeEach: () => sample(true),
  render: () => (
    <div data-app-primary-tab="/my-radius" style={{ width: 320, maxWidth: "100%" }} className="p-4">
      <SavedWallet places={[{ ...place, address: "5221 Buckeystown Pike, Ste A, Frederick, MD 21704" }]} openSlug={SLUG} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const stub = canvasElement.querySelector<HTMLElement>(".sw-stub")!;
    const address = within(stub).getByText("5221 Buckeystown Pike, Ste A, Frederick, MD 21704");
    // The raised stub fades in. Wait for that reveal before measuring.
    await waitFor(() => expect(address).toBeVisible());
    await expect(within(stub).getByText("Address")).toBeVisible();
    await expect(address.scrollWidth).toBeLessThanOrEqual(address.clientWidth);
  },
};

const eventSample = {
  slug: "workshop-saved-event", title: "Community concert", description: "The event is a sample for review.",
  starts_at: "2029-10-10T14:00:00-04:00", ends_at: "2029-10-10T16:00:00-04:00", timezone: "America/New_York",
  venue_name: "Community hall", address: "Frederick County", municipality: "frederick", category: "music", audience: [], is_free: true, source: "manual", is_verified: false,
  geom: { lat: 39.414, lng: -77.41 },
} satisfies Event;
const eventNow = new Date("2029-10-08T12:00:00-04:00");
function EventDeck({ multiple = false }: { multiple?: boolean }) {
  return <div data-app-primary-tab="/my-radius" className="w-[min(30rem,100vw)] max-w-full p-4">
    <SavedEventWallet events={multiple ? [eventSample, { ...eventSample, slug: "workshop-second-event", title: "Library story afternoon" }] : [eventSample]} now={eventNow} />
  </div>;
}
async function physicalWalletTarget(control: HTMLElement) {
  control.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
  let geometry: unknown;
  try {
    await waitFor(() => {
      const box = control.getBoundingClientRect();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      const owners = [[x, y], [x - 21, y], [x + 21, y], [x, y - 21], [x, y + 21]].map(([px, py]) => {
        const owner = control.ownerDocument.elementFromPoint(px, py);
        return { x: px, y: py, owned: owner !== null && control.contains(owner),
          owner: owner?.className, ownerText: owner?.textContent?.trim().slice(0, 80) };
      });
      geometry = { label: control.textContent?.trim(), root: getComputedStyle(document.documentElement).fontSize,
        bounds: { x: box.x, y: box.y, width: box.width, height: box.height }, owners };
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      for (const point of owners) expect(point.owned).toBe(true);
    });
  } catch (error) {
    console.info("Saved native target failure geometry", JSON.stringify(geometry));
    throw error;
  }
}

export const SingleCollapsedEventAt390: Story = {
  globals: { viewport: { value: "radiusMobile", isRotated: false } },
  beforeEach: () => sample(), render: () => <EventDeck />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const card = canvas.getByRole("listitem").firstElementChild!;
    const disclosure = canvas.getByRole("button", { name: "Show details for Community concert" });
    const opener = canvas.getByRole("link", { name: /^Community concert$/ });
    await physicalWalletTarget(opener);
    await physicalWalletTarget(disclosure);
    await expect(opener.contains(disclosure)).toBe(false);
    await expect(opener).toHaveAttribute("href", "/events/workshop-saved-event?returnTo=%2Fmy-radius");
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await expect(card.getBoundingClientRect().height).toBeLessThanOrEqual(96);
    await expect(disclosure.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await userEvent.click(disclosure);
    await waitFor(() => expect(canvas.getByRole("link", { name: /Open event/ })).toBeVisible());
    await expect(card.getBoundingClientRect().height).toBeGreaterThanOrEqual(186);
    await expect(disclosure).toHaveAttribute("aria-expanded", "true");
    await expect(opener).toHaveAttribute("href", "/events/workshop-saved-event?returnTo=%2Fmy-radius");
    await userEvent.click(canvas.getByRole("button", { name: "Hide details for Community concert" }));
    await expect(card.getBoundingClientRect().height).toBeLessThanOrEqual(96);
  },
};
async function multipleCollapsedWalletTargets({ canvasElement }: { canvasElement: HTMLElement }) {
  const canvas = within(canvasElement);
  const [first, last] = canvas.getAllByRole("listitem");
  // Closed cards are rows, not a tucked deck: each is as tall as its face, with no empty box beneath the name.
  for (const card of [first.firstElementChild!, last.firstElementChild!]) await expect(Math.abs(card.getBoundingClientRect().height - card.querySelector(".sw-face")!.getBoundingClientRect().height)).toBeLessThanOrEqual(1);
  // The second row starts on the first row's bottom hairline.
  await expect(Math.abs(last.getBoundingClientRect().top - first.getBoundingClientRect().bottom + 1)).toBeLessThanOrEqual(1);
  for (const name of ["Community concert", "Library story afternoon"]) {
    const opener = canvas.getByRole("link", { name });
    const disclosure = canvas.getByRole("button", { name: `Show details for ${name}` });
    await physicalWalletTarget(opener);
    await physicalWalletTarget(disclosure);
    await expect(opener.contains(disclosure)).toBe(false);
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
  }
  await userEvent.click(canvas.getByRole("button", { name: "Show details for Library story afternoon" }));
  await expect(last.firstElementChild!.getBoundingClientRect().height).toBeGreaterThanOrEqual(186);
  await waitFor(() => expect(canvas.getByRole("link", { name: /Open event/ })).toBeVisible());
}

export const MultipleCollapsedEventsAt390: Story = {
  ...SingleCollapsedEventAt390, render: () => <EventDeck multiple />,
  play: multipleCollapsedWalletTargets,
};

export const MultipleCollapsedEventsAt320WithEnlargedRoot: Story = {
  ...MultipleCollapsedEventsAt390,
  globals: { viewport: { value: "radiusMobileNarrow", isRotated: false } },
  beforeEach: () => {
    const cleanup = sample();
    const previous = document.documentElement.style.fontSize;
    document.documentElement.style.fontSize = "200%";
    return async () => {
      try { await cleanup(); }
      finally { document.documentElement.style.fontSize = previous; }
    };
  },
  render: () => <div data-wallet-narrow-frame style={{ width: 320, maxWidth: "100%" }}><EventDeck multiple /></div>,
  play: async ({ canvasElement }) => {
    const frame = canvasElement.querySelector<HTMLElement>("[data-wallet-narrow-frame]")!;
    await expect(frame.getBoundingClientRect().width).toBe(320);
    await expect(frame.scrollWidth).toBeLessThanOrEqual(frame.clientWidth + 1);
    await multipleCollapsedWalletTargets({ canvasElement });
  },
};

export const SavedShowtimesAt320: Story = {
  globals: { viewport: { value: "radiusMobileNarrow", isRotated: false } },
  beforeEach: () => sample(),
  render: () => {
    const show = {
      ...eventSample, title: "Community concert at New Spire Arts", is_free: false,
      ticket_url: "https://example.test/tickets/concert",
    };
    return (
      <div data-app-primary-tab="/my-radius" style={{ width: 320, maxWidth: "100%" }} className="p-4">
        <SavedEventWallet now={eventNow} events={[
          { ...show, ticket_status: "sold_out" },
          { ...show, slug: "workshop-evening", starts_at: "2029-10-10T19:30:00-04:00",
            ends_at: "2029-10-10T21:30:00-04:00", ticket_status: "check_tickets" },
        ]} />
      </div>
    );
  },
  play: async ({ canvasElement }) => {
    const [matinee, evening] = within(canvasElement).getAllByRole("listitem");
    const first = within(matinee.querySelector<HTMLElement>(".sw-face")!);
    const second = within(evening.querySelector<HTMLElement>(".sw-face")!);
    await expect(first.getByText("2:00 PM")).toBeVisible();
    await expect(first.getByText("Sold out")).toBeVisible();
    await expect(second.getByText("7:30 PM")).toBeVisible();
    await expect(second.getByText("Check tickets")).toBeVisible();
    await expect(first.queryByText("Check tickets")).toBeNull();
    await expect(second.queryByText("Sold out")).toBeNull();
    for (const row of [first, second]) {
      const opener = row.getByRole("link");
      await expect(opener.scrollWidth).toBeLessThanOrEqual(opener.clientWidth + 1);
      await physicalWalletTarget(opener);
      await physicalWalletTarget(row.getByRole("button"));
    }
    await userEvent.click(first.getByRole("button"));
    await waitFor(() => expect(within(matinee).getByRole("link", { name: "Ticket details" })).toBeVisible());
    await expect(within(matinee).getByText("Sold out")).toBeVisible();
  },
};

const sourcedEvent = {
  ...eventSample,
  slug: "weinberg-sourced-event",
  title: "Evening concert",
  source: "weinberg",
  source_url: "https://weinbergcenter.org/events/evening-concert",
  // FreshnessChip reads the real clock, not the wallet's `now`, so the check
  // time is two hours before the moment the story renders.
  last_verified_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
  is_verified: false,
} satisfies Event;

export const RaisedEventSourceNote: Story = {
  render: () => (
    <div data-app-primary-tab="/my-radius" className="w-[min(24rem,100vw)] max-w-full p-4">
      <SavedEventWallet events={[sourcedEvent]} now={eventNow} startRaised />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // The raised stub fades in. Wait for that reveal before asserting.
    await waitFor(() => expect(canvas.getByText(
      "This listing comes from Weinberg Center for the Arts.",
    )).toBeVisible());
    // The shared chip, the same wording the event page and place sheet use.
    await expect(canvas.getByText("Event checked at source · 2h ago")).toBeVisible();
    const source = canvas.getByRole("link", { name: /Event listing on weinbergcenter\.org/ });
    await expect(source).toHaveAttribute("href", "https://weinbergcenter.org/events/evening-concert");
    await expect(source).toHaveAttribute("target", "_blank");
  },
};

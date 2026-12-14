import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { CalendarCheck, CalendarPlus, Globe, Mail, Navigation, Phone, ShoppingBag, Ticket } from "lucide-react";
import { expect, within } from "storybook/test";

import SaveButton from "@/components/saved/SaveButton";
import { MobileActionBar, MobileBarLink, MOBILE_ACTION_BAR_HEIGHT_PX } from "./MobileActionBar";

/**
 * The place page's bottom action bar on a phone: a flat bar attached to the
 * bottom edge with one filled coral action (Directions) and quiet ink cells.
 * The page content above it carries the shell's bottom reserve, so the last
 * line of the page always scrolls clear of the bar.
 */
function PlaceBar({ cells, lastAction = "Order" }: { cells: 3 | 4; lastAction?: "Order" | "Reserve" }) {
  return (
    <div style={{ minHeight: "100vh", background: "var(--app-bg)" }}>
      <main
        className="app-main-reading mx-auto max-w-screen-md pt-4"
        data-bottom-nav-reserve="true"
      >
        <p className="text-[15px]" style={{ color: "var(--app-ink)" }}>
          Baker Park has a playground, picnic tables and tennis courts.
        </p>
        <p data-last-content className="mt-4 text-[13px]" style={{ color: "var(--app-ink-3)" }}>
          Updated Sep 19, 2026
        </p>
      </main>
      <MobileActionBar ariaLabel="Actions for Baker Park">
        <MobileBarLink
          href="https://www.google.com/maps/dir/?api=1&destination=39.4143,-77.4105"
          icon={Navigation}
          label="Directions"
          ariaLabel="Directions to Baker Park"
          external
          primary
          decisionAction="directions"
        />
        {cells === 4 && (
          <MobileBarLink href="mailto:parks@example.org" icon={Mail} label="Email" ariaLabel="Email Baker Park" decisionAction="email" />
        )}
        <MobileBarLink href="tel:3015550100" icon={Phone} label="Call" ariaLabel="Call Baker Park" decisionAction="call" />
        {cells === 4 ? (
          lastAction === "Reserve" ? (
            <MobileBarLink href="https://example.org/reserve" icon={CalendarCheck} label="Reserve" ariaLabel="Reserve at Baker Park" external decisionAction="reservation" />
          ) : (
            <MobileBarLink href="https://example.org/order" icon={ShoppingBag} label="Order" ariaLabel="Order at Baker Park" external decisionAction="order" />
          )
        ) : (
          <MobileBarLink href="https://example.org/" icon={Globe} label="Website" ariaLabel="Baker Park website" external decisionAction="website" />
        )}
      </MobileActionBar>
    </div>
  );
}

const meta = {
  title: "Radius UI/MobileActionBar",
  component: PlaceBar,
  parameters: { layout: "fullscreen" },
  args: { cells: 3 },
} satisfies Meta<typeof PlaceBar>;
export default meta;
type Story = StoryObj<typeof meta>;

async function expectBottomClearance(canvasElement: HTMLElement) {
  const bar = canvasElement.querySelector<HTMLElement>("[data-mobile-action-bar]")!;
  const main = within(canvasElement).getByRole("main");
  const padding = parseFloat(getComputedStyle(main).paddingBottom);
  await expect(Math.abs(padding - bar.getBoundingClientRect().height - 15)).toBeLessThanOrEqual(1);
}

async function expectFlatAttachedBar(canvasElement: HTMLElement) {
  const bar = canvasElement.querySelector<HTMLElement>("[data-mobile-action-bar]");
  if (!bar) throw new Error("The action bar must render.");
  const box = bar.getBoundingClientRect();
  const view = canvasElement.ownerDocument.defaultView!;
  const style = view.getComputedStyle(bar);
  // Attached to the bottom edge across the full width, with no lift.
  await expect(Math.abs(box.bottom - view.innerHeight)).toBeLessThanOrEqual(1);
  await expect(Math.round(box.left)).toBe(0);
  await expect(Math.round(box.width)).toBe(view.innerWidth);
  await expect(style.boxShadow).toBe("none");
  await expect(style.borderTopWidth).toBe("1px");
  await expect(Math.round(box.height)).toBe(MOBILE_ACTION_BAR_HEIGHT_PX);
  await expectBottomClearance(canvasElement);

  const toolbar = within(bar).getByRole("toolbar", { name: "Actions for Baker Park" });
  const toolbarBox = toolbar.getBoundingClientRect();
  // The toolbar itself never runs past the screen edge, even with four cells.
  await expect(toolbarBox.left).toBeGreaterThanOrEqual(-0.5);
  await expect(toolbarBox.right).toBeLessThanOrEqual(view.innerWidth + 0.5);
  const links = within(toolbar).getAllByRole("link");
  let filled = 0;
  for (const link of links) {
    const linkBox = link.getBoundingClientRect();
    // Every action keeps a 44px target and stays inside the bar.
    await expect(linkBox.height).toBeGreaterThanOrEqual(44);
    await expect(linkBox.width).toBeGreaterThanOrEqual(44);
    await expect(linkBox.left).toBeGreaterThanOrEqual(toolbarBox.left - 0.5);
    await expect(linkBox.right).toBeLessThanOrEqual(toolbarBox.right + 0.5);
    // No label is clipped.
    const label = link.querySelector("span")!;
    await expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
    if (view.getComputedStyle(link).backgroundColor !== "rgba(0, 0, 0, 0)") filled += 1;
  }
  // Directions is the one filled coral action.
  await expect(filled).toBe(1);

  // The page's own bottom reserve keeps its last line clear of the bar.
  const main = canvasElement.querySelector<HTMLElement>("main")!;
  await expect(parseFloat(view.getComputedStyle(main).paddingBottom)).toBeGreaterThanOrEqual(MOBILE_ACTION_BAR_HEIGHT_PX);
  await expect(canvasElement.ownerDocument.documentElement.scrollWidth).toBeLessThanOrEqual(view.innerWidth + 1);
}

export const Phone390: Story = {
  globals: { viewport: { value: "radiusMobile", isRotated: false } },
  play: async ({ canvasElement }) => expectFlatAttachedBar(canvasElement),
};

export const Phone320: Story = {
  globals: { viewport: { value: "radiusMobileNarrow", isRotated: false } },
  play: async ({ canvasElement }) => expectFlatAttachedBar(canvasElement),
};

export const FourActions375: Story = {
  args: { cells: 4 },
  globals: { viewport: { value: "radiusMobileCompact", isRotated: false } },
  play: async ({ canvasElement }) => expectFlatAttachedBar(canvasElement),
};

/** The tightest real case: four cells with the longest commerce label on a
 * 320px phone. Every cell keeps its 44px target and an unclipped label. */
export const FourActions320: Story = {
  args: { cells: 4, lastAction: "Reserve" },
  globals: { viewport: { value: "radiusMobileNarrow", isRotated: false } },
  play: async ({ canvasElement }) => expectFlatAttachedBar(canvasElement),
};

/** The event detail bar: Add to calendar, Tickets (the filled action),
 * Directions and Save. This is the widest real bar. Without tickets, the
 * filled action is Directions whenever the event has an address or a
 * precise location; Add to calendar is filled only when there is neither. */
function EventBar({ tickets = true }: { tickets?: boolean }) {
  return (
    <div style={{ minHeight: "100vh", background: "var(--app-bg)" }}>
      <main className="app-main-reading mx-auto max-w-screen-md pt-4" data-bottom-nav-reserve="true">
        <p className="text-[0.9375rem]" style={{ color: "var(--app-ink)" }}>
          {tickets
            ? "The concert starts at 7:30 PM at Baker Park."
            : "Family Fun Day starts at 2:00 PM at the Emmitsburg Branch Library."}
        </p>
      </main>
      {tickets ? (
        <MobileActionBar ariaLabel="Actions for the Baker Park concert">
          <MobileBarLink href="/api/calendar/sample.ics" icon={CalendarPlus} label="Add to calendar" ariaLabel="Add the Baker Park concert to your calendar" download />
          <MobileBarLink href="https://example.org/tickets" icon={Ticket} label="Tickets" ariaLabel="Tickets for the Baker Park concert" external primary decisionAction="ticket" />
          <MobileBarLink href="https://www.google.com/maps/dir/?api=1&destination=39.4143,-77.4105" icon={Navigation} label="Directions" ariaLabel="Directions to Baker Park" external decisionAction="directions" />
          <SaveButton refType="event" refId="story-baker-park-concert" label="Save the Baker Park concert" barLabel="Save" importLocalSavesOnMount={false} />
        </MobileActionBar>
      ) : (
        <MobileActionBar ariaLabel="Actions for Family Fun Day">
          <MobileBarLink href="/api/calendar/sample.ics" icon={CalendarPlus} label="Add to calendar" ariaLabel="Add Family Fun Day to your calendar" download />
          <MobileBarLink href="https://www.google.com/maps/dir/?api=1&destination=300+S+Seton+Ave%2C+Emmitsburg%2C+MD+21727" icon={Navigation} label="Directions" ariaLabel="Directions to Emmitsburg Branch Library" external primary decisionAction="directions" />
          <SaveButton refType="event" refId="story-family-fun-day" label="Save Family Fun Day" barLabel="Save" importLocalSavesOnMount={false} />
        </MobileActionBar>
      )}
    </div>
  );
}

/** Without tickets, Directions is the one filled cell, its label stays
 * visible, and no cell leaves the screen, at normal and enlarged text. */
async function expectDirectionsPrimary(canvasElement: HTMLElement, enlarged: boolean) {
  const doc = canvasElement.ownerDocument;
  const view = doc.defaultView!;
  await doc.fonts.ready;
  await expectBottomClearance(canvasElement);
  const toolbar = within(canvasElement).getByRole("toolbar", { name: "Actions for Family Fun Day" });
  const cells = [...toolbar.children] as HTMLElement[];
  await expect(cells).toHaveLength(3);
  let filled = 0;
  for (const cell of cells) {
    const box = cell.getBoundingClientRect();
    await expect(box.left).toBeGreaterThanOrEqual(-0.5);
    await expect(box.right).toBeLessThanOrEqual(view.innerWidth + 0.5);
    await expect(box.width).toBeGreaterThanOrEqual(44);
    await expect(box.height).toBeGreaterThanOrEqual(44);
    if (view.getComputedStyle(cell).backgroundColor !== "rgba(0, 0, 0, 0)") filled += 1;
  }
  await expect(filled).toBe(1);
  const directions = within(toolbar).getByRole("link", { name: "Directions to Emmitsburg Branch Library" });
  await expect(view.getComputedStyle(directions).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  await expect(directions).toHaveTextContent("Directions");
  await expect(parseFloat(view.getComputedStyle(directions).fontSize)).toBeGreaterThan(enlarged ? 14 : 0);
  const calendar = within(toolbar).getByRole("link", { name: "Add Family Fun Day to your calendar" });
  await expect(view.getComputedStyle(calendar).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  if (!enlarged) await expect(calendar).toHaveTextContent("Add to calendar");
  await expect(doc.documentElement.scrollWidth).toBeLessThanOrEqual(view.innerWidth + 1);
}

/** No cell may extend past the screen edge, and every cell keeps a 44px
 * target, at the normal text size and with text enlarged. */
async function expectNoCellOverflow(canvasElement: HTMLElement, enlarged: boolean) {
  const doc = canvasElement.ownerDocument;
  const view = doc.defaultView!;
  await doc.fonts.ready;
  await expectBottomClearance(canvasElement);
  const toolbar = within(canvasElement).getByRole("toolbar", { name: "Actions for the Baker Park concert" });
  const cells = [...toolbar.children] as HTMLElement[];
  await expect(cells).toHaveLength(4);
  for (const cell of cells) {
    const box = cell.getBoundingClientRect();
    await expect(box.left).toBeGreaterThanOrEqual(-0.5);
    await expect(box.right).toBeLessThanOrEqual(view.innerWidth + 0.5);
    await expect(box.width).toBeGreaterThanOrEqual(44);
    await expect(box.height).toBeGreaterThanOrEqual(44);
  }
  // Save, the last cell, is reachable at its center.
  const save = cells[3].getBoundingClientRect();
  const hit = doc.elementFromPoint(save.left + save.width / 2, save.top + save.height / 2);
  await expect(hit !== null && cells[3].contains(hit)).toBe(true);
  await expect(doc.documentElement.scrollWidth).toBeLessThanOrEqual(view.innerWidth + 1);
  const quiet = within(toolbar).getByRole("link", { name: "Directions to Baker Park" });
  const primary = within(toolbar).getByRole("link", { name: "Tickets for the Baker Park concert" });
  if (enlarged) {
    // Quiet cells keep the icon and their accessible name; the filled
    // action keeps its visible label.
    await expect(view.getComputedStyle(quiet).fontSize).toBe("0px");
    await expect(primary).toHaveTextContent("Tickets");
    await expect(parseFloat(view.getComputedStyle(primary).fontSize)).toBeGreaterThan(14);
  } else {
    await expect(parseFloat(view.getComputedStyle(quiet).fontSize)).toBeGreaterThan(0);
    // No label is clipped at the normal text size.
    for (const cell of cells) {
      for (const label of cell.querySelectorAll<HTMLElement>(":scope > span")) {
        await expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
      }
    }
  }
}

export const EventFourActions320: Story = {
  render: () => <EventBar />,
  globals: { viewport: { value: "radiusMobileNarrow", isRotated: false } },
  play: async ({ canvasElement }) => expectNoCellOverflow(canvasElement, false),
};

/** On a tablet the rail replaces the dock, but the action row still needs room. */
export const EventFourActionsTablet: Story = {
  ...EventFourActions320,
  globals: { viewport: { value: "radiusTablet", isRotated: false } },
};

/** The same bar with the reader's text size at 200 percent. */
export const EventFourActions320Text200: Story = {
  render: () => <EventBar />,
  globals: { viewport: { value: "radiusMobileNarrow", isRotated: false } },
  beforeEach: () => {
    const root = document.documentElement;
    const previous = root.style.fontSize;
    root.style.fontSize = "200%";
    return () => { root.style.fontSize = previous; };
  },
  play: async ({ canvasElement }) => expectNoCellOverflow(canvasElement, true),
};

/** An event with an address and no tickets: Directions is the filled action. */
export const EventDirectionsPrimary320: Story = {
  render: () => <EventBar tickets={false} />,
  globals: { viewport: { value: "radiusMobileNarrow", isRotated: false } },
  play: async ({ canvasElement }) => expectDirectionsPrimary(canvasElement, false),
};

/** The same bar with the reader's text size at 200 percent. */
export const EventDirectionsPrimary320Text200: Story = {
  render: () => <EventBar tickets={false} />,
  globals: { viewport: { value: "radiusMobileNarrow", isRotated: false } },
  beforeEach: () => {
    const root = document.documentElement;
    const previous = root.style.fontSize;
    root.style.fontSize = "200%";
    return () => { root.style.fontSize = previous; };
  },
  play: async ({ canvasElement }) => expectDirectionsPrimary(canvasElement, true),
};

export const Dark: Story = {
  globals: { viewport: { value: "radiusMobile", isRotated: false } },
  beforeEach: () => {
    const root = document.documentElement;
    const previous = root.getAttribute("data-appearance");
    root.setAttribute("data-appearance", "dark");
    return () => {
      if (previous === null) root.removeAttribute("data-appearance");
      else root.setAttribute("data-appearance", previous);
    };
  },
  play: async ({ canvasElement }) => expectFlatAttachedBar(canvasElement),
};

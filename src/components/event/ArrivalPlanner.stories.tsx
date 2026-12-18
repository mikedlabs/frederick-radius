import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, userEvent, within } from "storybook/test";
import AppToaster from "@/components/ui/AppToaster";
import { ARRIVAL_KEY, plannedShowtime } from "@/lib/plan/arrival";
import { eventCardVisual } from "./eventVisuals";
import EventVenuePhoto from "./EventVenuePhoto";
import ArrivalPlanner from "./ArrivalPlanner";

const visual = eventCardVisual({ source: "manual", venue_place_slug: "weinberg-center-for-the-arts-frederick" })!;
const start = Date.parse("2032-01-25T00:30:00Z");
const meta = {
  title: "Events/Arrival planner",
  component: ArrivalPlanner,
  parameters: { layout: "fullscreen", a11y: { test: "error" } },
  beforeEach() {
    const previous = localStorage.getItem(ARRIVAL_KEY);
    localStorage.removeItem(ARRIVAL_KEY);
    return () => {
      if (previous === null) localStorage.removeItem(ARRIVAL_KEY);
      else localStorage.setItem(ARRIVAL_KEY, previous);
    };
  },
  args: {
    slug: "sample-winter-jazz", title: "Winter Jazz", start, deadline: start, soldOut: false,
    venue: { key: "W".repeat(22), name: "Weinberg Center for the Arts" },
  },
  render: args => <main className="mx-auto max-w-xl px-4 py-5 text-[var(--app-ink)]">
    <p className="mb-3 text-sm text-[var(--app-ink-2)]"><strong>Frederick Radius</strong> · Sample event</p>
    <EventVenuePhoto visual={visual} priority />
    <h1 className="mt-4 text-3xl font-bold tracking-tight">{args.title}</h1>
    <p className="mt-1 font-semibold">{plannedShowtime(args.start)}{args.soldOut && " · Sold out"}</p>
    <p className="mb-3 border-b border-[var(--app-border)] pb-3">Weinberg Center for the Arts</p>
    <ArrivalPlanner {...args} />
    <AppToaster />
  </main>,
} satisfies Meta<typeof ArrivalPlanner>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Evening: Story = {};
export const Morning: Story = {
  args: { start: Date.parse("2032-01-24T15:00:00Z") },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    const toggle = await screen.findByRole("button", { name: "Plan my arrival" });
    await userEvent.click(toggle);
    await expect(screen.queryByRole("checkbox")).toBeNull();
    await expect(screen.getByText("Leave by 9:15 AM")).toBeVisible();
  },
};

export const Relocated: Story = {
  beforeEach() {
    localStorage.setItem(ARRIVAL_KEY, JSON.stringify({
      slug: "sample-winter-jazz", start, title: "Winter Jazz", mode: "walk", minutes: 5, dinner: false,
      venue: { key: "N".repeat(22), name: "New Spire Arts" },
    }));
  },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    await expect(await screen.findByText(/You planned for New Spire Arts/)).toBeVisible();
    await expect(screen.queryByText(/Leave by/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Plan my arrival" }));
    await userEvent.click(screen.getByRole("button", { name: "Replace plan" }));
    await expect(await screen.findByRole("button", { name: "Leave by 6:45 PM" })).toBeVisible();
    await expect(screen.queryByText(/You planned for New Spire Arts/)).toBeNull();
  },
};
export const TicketsInHand: Story = {
  args: { soldOut: true },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    const open = await screen.findByRole("button", { name: "Plan my arrival" });
    await userEvent.click(open);
    await expect(screen.getByText("Sold out. Plan only if you have tickets.")).toBeVisible();
    await expect(screen.getByText("Leave by 6:45 PM")).toBeVisible();
    await userEvent.click(screen.getByRole("checkbox"));
    await expect(screen.getByText("Leave by 5:35 PM")).toBeVisible();
    await userEvent.selectOptions(screen.getByLabelText("Dinner to venue"), "3");
    await expect(screen.getByText("Leave by 5:42 PM")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Walk" }));
    await expect(screen.getByText("Leave by 5:52 PM")).toBeVisible();
    await expect(screen.getByText("6:12 PM")).toBeVisible();
    await expect(screen.getByText("7:15 PM")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Save arrival plan" }));
    await expect(await screen.findByRole("button", { name: "Leave by 5:52 PM" })).toBeVisible();
  },
};

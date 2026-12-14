import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, within } from "storybook/test";
import { PARKED_GARAGE_KEY } from "@/hooks/useParkedGarage";
import GettingThere from "./GettingThere";

const meta = {
  title: "Events/Getting there",
  component: GettingThere,
  globals: { viewport: { value: "radiusMobileNarrow", isRotated: false } },
  args: {
    travel: {
      point: { lat: 39.4141261, lng: -77.4116974 }, note: null, rail: null, endLabel: null,
      garage: {
        name: "Court Street Garage", slug: "court-street-parking-garage-frederick",
        address: "2 S Court St, Frederick, MD", distance: "237 ft", rates: "$1/hr",
        geom: { lat: 39.4135367, lng: -77.4120474 },
      },
      bus: {
        name: "Square Corner", id: "162876", location: "East Patrick Street at North Market Street",
        routes: ["40", "61", "BJS"], distance: "249 ft", outbound: null, returning: null,
      },
    },
  },
} satisfies Meta<typeof GettingThere>;
export default meta;
type Story = StoryObj<typeof meta>;

export const WalkAndDrive: Story = {};

export const BusDetails: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const bus = canvas.getByText("By bus").closest("summary")!;
    expect(bus.closest("details")).not.toHaveAttribute("open");
    await userEvent.click(bus);
    expect(canvas.getByRole("link", { name: "Plan bus ride home" })).toBeVisible();
    expect(canvas.getByRole("link", { name: "Walk to venue" })).toBeVisible();
    expect(canvas.getByRole("link", { name: "Drive to garage" })).toBeVisible();
  },
};

export const ParkedForAShow: Story = {
  args: { travel: { ...meta.args.travel, walkUntil: Date.parse("2099-01-01T00:00:00Z") } },
  beforeEach: () => {
    const previous = localStorage.getItem(PARKED_GARAGE_KEY);
    localStorage.removeItem(PARKED_GARAGE_KEY);
    return () => {
      if (previous !== null) localStorage.setItem(PARKED_GARAGE_KEY, previous);
      else localStorage.removeItem(PARKED_GARAGE_KEY);
    };
  },
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /I parked here/ }));
    expect(canvas.getByRole("link", { name: "Walk to venue" })).toBeVisible();
    expect(canvas.getByRole("link", { name: "Walk back" })).toBeVisible();
    expect(canvas.getByRole("button", { name: /Clear parking/ })).toBeVisible();
  },
};

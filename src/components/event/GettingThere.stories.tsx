import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, within } from "storybook/test";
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

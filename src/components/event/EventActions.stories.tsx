import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, within } from "storybook/test";
import EventActions from "./EventActions";

const meta = {
  title: "Radius UI/Event actions",
  component: EventActions,
  args: {
    event: {
      slug: "sample-winter-show", title: "Sample winter show", venue_name: "Sample venue",
      starts_at: "2026-12-20T00:30Z", ends_at: "2026-12-20T02:30Z",
    },
    actions: ["share"],
  },
  globals: { viewport: { value: "radiusMobileNarrow", isRotated: false } },
} satisfies Meta<typeof EventActions>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EventPage: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: "Share Sample winter show" })).toBeVisible();
    const download = canvas.getByRole("link", { name: "Download story image for Sample winter show" });
    await expect(download).toHaveAttribute("download", "sample-winter-show.png");
    await expect(download.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
  },
};

export const CompactSheet: Story = {
  args: { labeled: true, actions: ["calendar", "share"] },
};

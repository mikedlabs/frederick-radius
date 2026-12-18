import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, within } from "storybook/test";
import SourceChip from "./SourceChip";
import FreshnessChip from "./FreshnessChip";

const meta = {
  title: "Trust/Source and age",
  component: SourceChip,
  args: { label: "Frederick County Public Libraries" },
} satisfies Meta<typeof SourceChip>;
export default meta;

export const Schedule: StoryObj<typeof meta> = {
  render: (args) => (
    <div className="flex max-w-full flex-wrap items-baseline gap-x-2" style={{ color: "var(--app-ink-2)" }}>
      <SourceChip {...args} />
      <FreshnessChip compact subject="Hours" iso="2026-01-02T13:00:00Z" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Frederick County Public Libraries")).toBeVisible();
    await expect(canvas.getByText(/Hours last checked/)).toBeVisible();
  },
};

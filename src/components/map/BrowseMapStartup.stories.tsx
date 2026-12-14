import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, userEvent, within } from "storybook/test";
import SpatialBottomSheet from "@/components/shell/SpatialBottomSheet";
import { SpatialPhotoRow } from "@/components/shell/SpatialPlacePhoto";
import type { SheetSnapPoint } from "@/hooks/useViewportPaddingSync";

// Isolate the recovery list from the renderer, live layers and photo providers.
function DelayedMapPlaces() {
  const [snap, setSnap] = useState<SheetSnapPoint>("expanded");
  return (
    <div className="relative h-dvh bg-[var(--app-bg)] text-[var(--app-ink)]">
      <SpatialBottomSheet snap={snap} onSnapChange={setSnap}
        headerSummary={<span role="status">Map is still loading</span>}>
        <ul>
          <SpatialPhotoRow slug="monocacy-national-battlefield-frederick" name="Monocacy National Battlefield"
            category="park" bundledOnly>
            {thumb => <button type="button" onClick={() => setSnap("half")}
              className="flex min-h-11 items-center gap-2 text-left">{thumb}Monocacy National Battlefield</button>}
          </SpatialPhotoRow>
        </ul>
      </SpatialBottomSheet>
    </div>
  );
}

const meta = {
  title: "Map/Slow startup",
  component: DelayedMapPlaces,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof DelayedMapPlaces>;
export default meta;
type Story = StoryObj<typeof meta>;

export const BundledPlacesOnly: Story = {
  globals: { viewport: { value: "radiusMobileNarrow", isRotated: false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvasElement.querySelector("img")).toBeNull();
    await expect(canvas.getByRole("button", { name: "Full" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(canvas.getByRole("button", { name: "Monocacy National Battlefield" }));
    await expect(canvas.getByRole("button", { name: "Half" })).toHaveAttribute("aria-pressed", "true");
  },
};

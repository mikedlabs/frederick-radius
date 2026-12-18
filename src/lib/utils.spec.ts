import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { appTypeSteps, cn } from "./utils";

it("keeps an independent foreground and one winning size for every app type step", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  for (const name of appTypeSteps) {
    expect(css).toContain(`--text-${name}: var(--app-size-${name});`);
    const size = "text-" + name;
    expect(cn("text-sm", size, "text-[var(--app-on-brand)]")).toBe(size + " text-[var(--app-on-brand)]");
    expect(cn("text-app-ink", size, "text-sm")).toBe("text-app-ink text-sm");
    expect(cn("sm:text-xs", "sm:" + size, "sm:text-app-link")).toBe("sm:" + size + " sm:text-app-link");
  }
});

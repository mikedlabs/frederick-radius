"use client";

import { useEffect, useState, type ReactNode } from "react";

export default function EmbedThemeFrame({
  scope,
  children,
}: {
  scope: string;
  children: ReactNode;
}) {
  const [appearance, setAppearance] = useState<"dark" | "light">("dark");

  useEffect(() => {
    const theme = new URLSearchParams(window.location.search).get("theme");
    if (theme === "light") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read embed query parameter client-side so the route stays ISR-cacheable
      setAppearance("light");
    }
  }, []);

  return (
    <div
      data-appearance={appearance}
      data-embed-widget={scope}
      className="min-h-dvh p-3 sm:p-5"
      style={{
        background: "var(--app-bg)",
        color: "var(--app-ink)",
      }}
    >
      {children}
    </div>
  );
}

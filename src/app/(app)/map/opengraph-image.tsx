import { ImageResponse } from "next/og";
import { BRAND } from "@/lib/brand";

export const alt = "Frederick Radius Spatial Map · Frederick County, Maryland";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function MapOpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px",
          background: BRAND.colors.darkCanvas,
          color: BRAND.colors.darkInk,
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "12px",
              fontSize: "20px",
              letterSpacing: "0.14em",
              textTransform: "uppercase",
              color: BRAND.colors.signalVermilion,
              fontWeight: 700,
            }}
          >
            <span>FREDERICK RADIUS · SPATIAL INSTRUMENT</span>
          </div>
          <div
            style={{
              padding: "8px 16px",
              borderRadius: "6px",
              border: `1px solid ${BRAND.colors.darkBorder}`,
              background: BRAND.colors.darkSurface,
              color: BRAND.colors.instrumentAmber,
              fontSize: "18px",
              fontWeight: 600,
            }}
          >
            12 Incorporated Municipalities · Live Telemetry
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px", maxWidth: "960px" }}>
          <div
            style={{
              fontSize: "72px",
              fontWeight: 800,
              lineHeight: 1.04,
              letterSpacing: "-0.03em",
              color: BRAND.colors.darkInk,
            }}
          >
            Frederick County starts where you are.
          </div>
          <div
            style={{
              fontSize: "28px",
              lineHeight: 1.35,
              color: BRAND.colors.darkMutedInk,
            }}
          >
            Verified open hours, live events, parking walk rings, creek gauges, and corridor fallback across Frederick County, MD.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            paddingTop: "24px",
            borderTop: `1px solid ${BRAND.colors.darkBorder}`,
            fontSize: "20px",
            color: BRAND.colors.darkMutedInk,
          }}
        >
          <span>frederickradius.app/map</span>
          <span style={{ color: BRAND.colors.darkLink, fontWeight: 700 }}>
            Obsidian Studio Edition 2.0
          </span>
        </div>
      </div>
    ),
    size,
  );
}

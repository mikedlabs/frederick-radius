import type { SVGProps } from "react";

/**
 * Minimalist single-stroke architectural and landscape emblems for Frederick
 * County's 13 communities. Decorative only (aria-hidden) so headings keep
 * clean accessible names, using currentColor so light and dark themes hold
 * exact token contrast.
 */
export default function TownEmblem({
  slug,
  size = 20,
  className,
  ...rest
}: {
  slug: string;
  size?: number;
} & Omit<SVGProps<SVGSVGElement>, "width" | "height">) {
  const shared = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.65,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className,
    ...rest,
  };

  switch (slug) {
    case "frederick":
      // Carroll Creek stone arch bridge over water
      return (
        <svg {...shared}>
          <path d="M2 14h20" />
          <path d="M4 14v-3.5h16V14" />
          <path d="M7.5 14a4.5 4.5 0 0 1 9 0" />
          <path d="M3 18c2.2-1 4.4 1 6.6 0s4.4 1 6.6 0 3.3.6 4.8 0" />
        </svg>
      );
    case "brunswick":
      // B&O rail heritage & Potomac river line
      return (
        <svg {...shared}>
          <circle cx="12" cy="10.5" r="5.5" />
          <circle cx="12" cy="10.5" r="1.5" />
          <path d="M12 5v4M12 12v4M6.5 10.5h4M13.5 10.5h4" />
          <path d="M3 19.5c2.5-1.1 5 1.1 7.5 0s5 1.1 7.5 0c1-.4 2-.3 3 0" />
        </svg>
      );
    case "thurmont":
      // Catoctin ridges and covered bridge gable
      return (
        <svg {...shared}>
          <path d="M2 17l6-9 4.5 5.5 3.5-4.5 6 8" />
          <path d="M6 17h12" />
          <path d="M9 17v-3h6v3" />
        </svg>
      );
    case "middletown":
      // Valley saddle between South Mountain and Catoctin
      return (
        <svg {...shared}>
          <path d="M2 15c3.5-5 6.5-5 10 0 3.5-5 6.5-5 10 0" />
          <path d="M12 11v8" />
          <path d="M8.5 19h7" />
        </svg>
      );
    case "walkersville":
      // Heritage rail ties & Monocacy bridge span
      return (
        <svg {...shared}>
          <path d="M7 4l-2 16M17 4l2 16" />
          <path d="M6.5 7.5h11M6 12h12M5.5 16.5h13" />
        </svg>
      );
    case "emmitsburg":
      // Mountain foothills and stone arch landmark
      return (
        <svg {...shared}>
          <path d="M3 18l5-8 4 4.5 4-6.5 5 10" />
          <path d="M9 18v-3a3 3 0 0 1 6 0v3" />
          <path d="M2 18h20" />
        </svg>
      );
    case "new-market":
      // Historic Main Street gable roofline & signpost
      return (
        <svg {...shared}>
          <path d="M3 12l9-7 9 7" />
          <path d="M6 10v9h12v-9" />
          <path d="M10.5 19v-5h3v5" />
        </svg>
      );
    case "mount-airy":
      // Four-county ridge compass crossroads
      return (
        <svg {...shared}>
          <circle cx="12" cy="12" r="7.5" />
          <path d="M12 3v3M12 18v3M3 12h3M18 12h3" />
          <path d="M12 8.5l2 3.5-2 3.5-2-3.5 2-3.5z" />
        </svg>
      );
    case "myersville":
      // Valley gap and winding creek
      return (
        <svg {...shared}>
          <path d="M2 13l5-5 5 5 5-5 5 5" />
          <path d="M4 18c2.8-1.5 5.2 1.5 8 0s5.2 1.5 8 0" />
        </svg>
      );
    case "woodsboro":
      // Woodland evergreens and historic trail
      return (
        <svg {...shared}>
          <path d="M9 5l-4.5 7h9L9 5z" />
          <path d="M9 12v7" />
          <path d="M16.5 8l-3.5 5.5h7L16.5 8z" />
          <path d="M16.5 13.5V19" />
          <path d="M3 19h18" />
        </svg>
      );
    case "burkittsville":
      // South Mountain gap and historic stone wall
      return (
        <svg {...shared}>
          <path d="M2 15l6-7 4 4 4-4 6 7" />
          <path d="M4 19h16" />
          <path d="M6 16.5h4M14 16.5h4" />
        </svg>
      );
    case "rosemont":
      // Quiet village gable over hillside
      return (
        <svg {...shared}>
          <path d="M6 12.5L12 7l6 5.5" />
          <path d="M8.5 11v6h7v-6" />
          <path d="M3 19c4-2 14-2 18 0" />
        </svg>
      );
    case "urbana":
      // Rolling piedmont hills & canopy
      return (
        <svg {...shared}>
          <circle cx="12" cy="9" r="4" />
          <path d="M12 13v4" />
          <path d="M2 19c3.5-2.5 6.5-2.5 10 0 3.5-2.5 6.5-2.5 10 0" />
        </svg>
      );
    default:
      // Cartographic location pin fallback
      return (
        <svg {...shared}>
          <path d="M12 20s6-5.2 6-10a6 6 0 1 0-12 0c0 4.8 6 10 6 10z" />
          <circle cx="12" cy="10" r="2" />
        </svg>
      );
  }
}

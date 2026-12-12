import { permanentRedirect } from "next/navigation";

/**
 * Root doorway: send visitors straight to /today with no gate before value.
 * /welcome remains available as an opt-in intro route.
 */
export default function Home() {
  permanentRedirect("/today");
}

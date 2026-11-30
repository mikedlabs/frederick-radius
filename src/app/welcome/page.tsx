import type { Metadata } from "next";
import WelcomeFlow from "@/components/welcome/WelcomeFlow";
import { loadTodayEventSnapshot } from "@/lib/loaders/todayEventSnapshot";

export const metadata: Metadata = {
  robots: { index: false },
  title: "Welcome",
  description:
    "Set your Frederick County preferences and seed your first saved outing in two taps.",
};

/**
 * First-run entry route. Lives outside the (app) route group so it renders
 * chrome-free with instant Skip and seeds one real Frederick County place plus
 * one real upcoming event when completed.
 */
export default async function WelcomePage() {
  let starterEventSlug: string | null = null;
  let starterEventTitle: string | null = null;
  try {
    const snapshot = await loadTodayEventSnapshot(new Date());
    const first = snapshot.publicEvents[0];
    if (first?.slug) {
      starterEventSlug = first.slug;
      starterEventTitle = first.title;
    }
  } catch {
    // Non-fatal: Welcome still works and seeds the chosen place cleanly.
  }

  return (
    <WelcomeFlow
      starterEventSlug={starterEventSlug}
      starterEventTitle={starterEventTitle}
    />
  );
}

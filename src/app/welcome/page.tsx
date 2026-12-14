import type { Metadata } from "next";
import WelcomeFlow from "@/components/welcome/WelcomeFlow";

export const metadata: Metadata = {
  robots: { index: false },
  title: "Welcome",
  description: "Set your interests and choose resident or visitor recommendations.",
};

export default function WelcomePage() {
  return <WelcomeFlow />;
}

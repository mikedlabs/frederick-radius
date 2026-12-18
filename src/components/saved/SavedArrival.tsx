"use client";

import { useState, type MouseEvent } from "react";
import Link from "next/link";
import { Clock3 } from "lucide-react";
import { changeArrival } from "@/hooks/useArrivalPlan";
import { Button } from "@/components/ui/Button";
import { withBrowseReturnTo } from "@/lib/browse-return";
import type { ArrivalPlan } from "@/lib/plan/arrival";
import { plannedShowtime } from "@/lib/plan/arrival";
import { walletFocusAfterRemoval } from "./SavedWallet";

// A private reminder may outlive the listing. Only detail and Today's
// matched public snapshot can confirm travel or the scheduled start.
export default function SavedArrival({ plan }: { plan: ArrivalPlan }) {
  const [error, setError] = useState<string | null>(null);
  return <section aria-label="Arrival plan" className="border-b border-[var(--app-border)] py-3">
    <h2 className="flex items-center gap-2 font-semibold"><Clock3 aria-hidden size={18} />Arrival plan</h2>
    <p className="mt-2 [overflow-wrap:anywhere]">{plan.title}</p>
    <p className="text-sm text-[var(--app-ink-2)]">Planned for {plannedShowtime(plan.start)}</p>
    <p className="text-sm text-[var(--app-ink-2)] [overflow-wrap:anywhere]">
      {plan.venue ? `Saved venue · ${plan.venue.name}` : "Confirm the venue before using this plan."}
    </p>
    <div className="flex flex-wrap items-center gap-x-4">
      <Link prefetch={false} href={withBrowseReturnTo(`/events/${plan.slug}`, "/my-radius") + "#arrival"}
        className="inline-flex min-h-11 items-center font-semibold text-[var(--app-link)] underline underline-offset-4">
        Check time and venue
      </Link>
      <Button variant="quiet" onClick={async (event: MouseEvent<HTMLButtonElement>) => {
        const moveFocus = walletFocusAfterRemoval(event.currentTarget);
        const problem = await changeArrival(plan, null);
        if (problem) setError(problem);
        else moveFocus();
      }}>Remove plan</Button>
    </div>
    {error && <p role="alert">{error}</p>}
  </section>;
}

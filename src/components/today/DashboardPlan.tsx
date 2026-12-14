import { Suspense, type ReactNode } from "react";
import { dashboardProgram, type DashboardProps } from "./DashboardPicks";
import DashboardPlanView from "./DashboardPlanView";

export default async function DashboardPlan({ eventsPromise, now, initialScope, children }: DashboardProps & { children: ReactNode }) {
  const { events, savedTimes } = await dashboardProgram(eventsPromise, now, initialScope);
  // The county page is prerendered. Personalization reads the browser URL
  // and may suspend until hydration. Reuse the same public agenda in that
  // case so the initial document still has the calendar and recovery path.
  return (
    <Suspense fallback={children}>
      <DashboardPlanView events={events} savedTimes={savedTimes} initialScope={initialScope}>
        {children}
      </DashboardPlanView>
    </Suspense>
  );
}

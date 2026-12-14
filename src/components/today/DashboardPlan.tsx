import type { ReactNode } from "react";
import { dashboardProgram, type DashboardProps } from "./DashboardPicks";
import DashboardPlanView from "./DashboardPlanView";

export default async function DashboardPlan({ eventsPromise, now, initialScope, children }: DashboardProps & { children: ReactNode }) {
  const { events, savedTimes } = await dashboardProgram(eventsPromise, now, initialScope);
  return <DashboardPlanView events={events} savedTimes={savedTimes} initialScope={initialScope}>
    {children}
  </DashboardPlanView>;
}

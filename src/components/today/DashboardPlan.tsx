import { dashboardProgram, type DashboardProps } from "./DashboardPicks";
import DashboardPlanView from "./DashboardPlanView";

export default async function DashboardPlan({ eventsPromise, now, initialScope }: DashboardProps) {
  const { events } = await dashboardProgram(eventsPromise, now, initialScope);
  return <DashboardPlanView events={events} initialScope={initialScope} />;
}

import { dashboardProgram, type DashboardProps } from "./DashboardPicks";
import DashboardPlanView from "./DashboardPlanView";

export default async function DashboardPlan({ eventsPromise, now, initialScope, starters }: DashboardProps & { starters: string[] }) {
  const { events } = await dashboardProgram(eventsPromise, now, initialScope);
  return <DashboardPlanView events={events} starters={starters} initialScope={initialScope} />;
}

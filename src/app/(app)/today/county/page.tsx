import HomePage, { generateMetadata } from "../page";

export { generateMetadata };

// Static ISR twin of /today for anonymous countywide visitors (no ?in= query,
// no fr_scope cookie, no auth session). src/proxy.ts rewrites eligible /today
// requests here so first-time visitors hit the 5-minute edge cache while
// town-scoped visitors still receive exact server-rendered town photography.
export const revalidate = 300;

export default function CountyTodayPage() {
  return <HomePage searchParams={Promise.resolve({ in: "county" })} />;
}

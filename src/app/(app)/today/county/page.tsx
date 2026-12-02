import HomePage, { generateMetadata } from "../page";

export { generateMetadata };

// Static ISR twin of /today for countywide visitors without ?in= or fr_scope
// cookies. next.config.ts beforeFiles rewrites eligible /today requests here
// in-process so first-time visitors hit the cached ISR document while
// town-scoped visitors still receive exact server-rendered town photography.
// src/proxy.ts redirects direct /today/county requests back to /today.
export const revalidate = 300;

export default function CountyTodayPage() {
  return <HomePage searchParams={Promise.resolve({ in: "county" })} />;
}

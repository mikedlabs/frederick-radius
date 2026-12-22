import HomePage, { generateMetadata } from "../page";

export { generateMetadata };

// Static ISR twin of /today for countywide visitors without ?in= or fr_scope
// cookies. next.config.ts beforeFiles rewrites eligible /today requests here
// in-process so first-time visitors hit the cached ISR document while
// town-scoped visitors still receive exact server-rendered town photography.
// src/proxy.ts redirects direct /today/county requests back to /today.
export const revalidate = 300;
// Next does not inherit this limit from ../page.
export const maxDuration = 30;

const STATIC_COUNTY_SYMBOL = Symbol.for("frederick-radius.today.static-county");

export default function CountyTodayPage() {
  const staticSearchParams: Record<string, string | string[] | undefined> = {
    in: "county",
  };
  Object.defineProperty(staticSearchParams, STATIC_COUNTY_SYMBOL, {
    value: true,
    enumerable: false,
  });
  return <HomePage searchParams={Promise.resolve(staticSearchParams)} />;
}

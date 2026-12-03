import OpenNowPage, { metadata } from "../page";

export { metadata };

// Static ISR twin of /open-now for unscoped countywide visitors without ?in=,
// fr_scope, or fr_home_muni cookies. next.config.ts beforeFiles rewrites
// eligible /open-now requests here in-process so first-time visitors hit the
// cached ISR document while town-scoped visitors still get live town ranking.
// src/proxy.ts redirects direct /open-now/county requests back to /open-now.
export const revalidate = 120;

const STATIC_COUNTY_OPEN_NOW_SYMBOL = Symbol.for("frederick-radius.open-now.static-county");

export default function CountyOpenNowPage() {
  const staticSearchParams: { in?: string | string[] } = { in: "county" };
  Object.defineProperty(staticSearchParams, STATIC_COUNTY_OPEN_NOW_SYMBOL, {
    value: true,
    enumerable: false,
  });
  return <OpenNowPage searchParams={Promise.resolve(staticSearchParams)} />;
}

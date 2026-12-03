/**
 * Normalize internal static ISR twin routes back to their public canonical
 * pathname so SSR/ISR prerendering and client hydration agree on route state.
 */
export function canonicalRoutePathname(pathname: string | null | undefined): string {
  if (!pathname) return "/";
  if (pathname === "/today/county") return "/today";
  if (pathname === "/open-now/county") return "/open-now";
  return pathname;
}

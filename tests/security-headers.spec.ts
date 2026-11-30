import { describe, expect, it } from "vitest";
import config from "../next.config";

describe("browser security headers", () => {
  it("allows only the official Maryland CHART camera viewer to be framed", async () => {
    const rules = await config.headers?.();
    const catchAll = rules?.find((rule) => rule.source === "/:path*");
    const policyRules = rules?.filter((rule) =>
      rule.headers.some((header) => header.key === "Content-Security-Policy"),
    );
    const policy = catchAll?.headers.find(
      (header) => header.key === "Content-Security-Policy",
    )?.value;

    const embedRule = rules?.find((rule) => rule.source === "/embed/:path*");
    const embedPolicy = embedRule?.headers.find(
      (header) => header.key === "Content-Security-Policy",
    )?.value;

    // Catch-all locks frame-ancestors 'none'; only /embed/:path* permits third-party framing.
    expect(policyRules).toEqual([catchAll, embedRule]);
    expect(policy).toContain("frame-src 'self' https://chart.maryland.gov");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).not.toContain("frame-src *");
    expect(embedPolicy).toContain("frame-ancestors *");
    expect(embedPolicy).not.toContain("frame-src *");
  });
});

import { describe, expect, it } from "vitest";
import { extractJsonLdHoursFromHtml } from "../scripts/lib/website-jsonld-hours";

const PLACE = {
  slug: "market-street-cafe-frederick",
  name: "Market Street Cafe",
  address: "123 N Market St, Frederick, MD 21701",
  municipality: "Frederick",
  phone: "(301) 555-0199",
  website: "https://www.marketstreetcafe.example/",
};

const OBSERVED = "2026-11-29T18:00:00.000Z";

describe("extractJsonLdHoursFromHtml", () => {
  it("extracts verified openingHoursSpecification when hostname and phone/address match", () => {
    const html = `<html><head><script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "CafeOrCoffeeShop",
      name: "Market Street Cafe",
      url: "https://marketstreetcafe.example",
      telephone: "301-555-0199",
      address: {
        "@type": "PostalAddress",
        streetAddress: "123 N Market St",
        addressLocality: "Frederick",
        addressRegion: "MD",
        postalCode: "21701",
      },
      openingHoursSpecification: [
        {
          "@type": "OpeningHoursSpecification",
          dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
          opens: "07:00",
          closes: "17:00",
        },
        {
          "@type": "OpeningHoursSpecification",
          dayOfWeek: "https://schema.org/Saturday",
          opens: "08:00",
          closes: "16:00",
        },
      ],
    })}</script></head><body></body></html>`;

    const record = extractJsonLdHoursFromHtml(PLACE, {
      url: "https://marketstreetcafe.example/",
      html,
      observedAt: OBSERVED,
    });
    expect(record).not.toBeNull();
    expect(record?.hours.mon).toEqual([{ open: "07:00", close: "17:00" }]);
    expect(record?.hours.sat).toEqual([{ open: "08:00", close: "16:00" }]);
    expect(record?.hours.sun).toEqual([]);
    expect(record?.identity_proof.matched_fields).toContain("phone");
    expect(record?.identity_proof.matched_fields).toContain("street");
  });

  it("extracts standard openingHours shorthand strings", () => {
    const html = `<html><head><script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Restaurant",
      name: "Market Street Cafe",
      telephone: "+13015550199",
      openingHours: ["Mo-Fr 11:00-21:00", "Sa-Su 12:00-22:00"],
    })}</script></head></html>`;

    const record = extractJsonLdHoursFromHtml(PLACE, {
      url: "https://www.marketstreetcafe.example/",
      html,
      observedAt: OBSERVED,
    });
    expect(record?.hours.mon).toEqual([{ open: "11:00", close: "21:00" }]);
    expect(record?.hours.sun).toEqual([{ open: "12:00", close: "22:00" }]);
  });

  it("rejects mismatched phone or different state locations", () => {
    const html = `<html><head><script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Restaurant",
      name: "Market Street Cafe",
      telephone: "202-555-9999",
      address: {
        "@type": "PostalAddress",
        streetAddress: "999 Other St",
        addressRegion: "VA",
        postalCode: "20175",
      },
      openingHours: ["Mo-Su 09:00-17:00"],
    })}</script></head></html>`;

    expect(
      extractJsonLdHoursFromHtml(PLACE, {
        url: "https://www.marketstreetcafe.example/",
        html,
        observedAt: OBSERVED,
      }),
    ).toBeNull();
  });

  it("rejects pages with specialOpeningHoursSpecification so holiday overrides are not dropped", () => {
    const html = `<html><head><script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Restaurant",
      name: "Market Street Cafe",
      telephone: "301-555-0199",
      openingHours: ["Mo-Fr 09:00-17:00"],
      specialOpeningHoursSpecification: [{ "@type": "OpeningHoursSpecification", validFrom: "2026-12-25" }],
    })}</script></head></html>`;

    expect(
      extractJsonLdHoursFromHtml(PLACE, {
        url: "https://www.marketstreetcafe.example/",
        html,
        observedAt: OBSERVED,
      }),
    ).toBeNull();
  });
});

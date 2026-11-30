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

  it("extracts Schema.org microdata openingHours when page phone/address match", () => {
    const html = `<html><body>
      <h1>Market Street Cafe</h1>
      <p>123 N Market St, Frederick, MD 21701 | (301) 555-0199</p>
      <meta itemprop="openingHours" content="Mo-Fr 08:00-18:00" />
      <meta itemprop="openingHours" content="Sa 09:00-17:00" />
    </body></html>`;

    const record = extractJsonLdHoursFromHtml(PLACE, {
      url: "https://www.marketstreetcafe.example/",
      html,
      observedAt: OBSERVED,
    });
    expect(record?.hours.mon).toEqual([{ open: "08:00", close: "18:00" }]);
    expect(record?.hours.sat).toEqual([{ open: "09:00", close: "17:00" }]);
    expect(record?.hours.sun).toEqual([]);
  });

  it("extracts unambiguous full 7-day visible weekly hours on verified pages", () => {
    const html = `<html><body>
      <h2>Market Street Cafe</h2>
      <p>123 N Market St, Frederick, MD 21701 · Call 301-555-0199</p>
      <div>
        <p>Monday - Friday: 11:00 AM - 9:00 PM</p>
        <p>Saturday: 12:00 PM - 10:00 PM</p>
        <p>Sunday: Closed</p>
      </div>
    </body></html>`;

    const record = extractJsonLdHoursFromHtml(PLACE, {
      url: "https://www.marketstreetcafe.example/",
      html,
      observedAt: OBSERVED,
    });
    expect(record?.hours.mon).toEqual([{ open: "11:00", close: "21:00" }]);
    expect(record?.hours.sat).toEqual([{ open: "12:00", close: "22:00" }]);
    expect(record?.hours.sun).toEqual([]);
  });

  it("rejects conflicting visible weekly hours blocks on the same page", () => {
    const html = `<html><body>
      <p>123 N Market St, Frederick, MD 21701 · 301-555-0199</p>
      <div><p>Monday - Sunday: 9:00 AM - 5:00 PM</p></div>
      <div><p>Monday - Sunday: 10:00 AM - 6:00 PM</p></div>
    </body></html>`;

    expect(
      extractJsonLdHoursFromHtml(PLACE, {
        url: "https://www.marketstreetcafe.example/",
        html,
        observedAt: OBSERVED,
      }),
    ).toBeNull();
  });
});

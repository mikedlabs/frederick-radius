// @vitest-environment jsdom
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import EmergencyPage from "@/app/(app)/emergency/page";
import ContactsDirectory from "@/components/contacts/ContactsDirectory";
import { DEPARTMENTS } from "@/data/departments";
import { clientPlaceBySlug } from "@/lib/loaders/places-client";

// Closed client-only sheets have no part in the directory’s server-rendered call links.
vi.mock("@/components/ui/BottomSheet", () => ({ default: () => null, SheetHandle: () => null }));

function renderPage(page: ReactElement) {
  const root = document.createElement("div");
  root.innerHTML = renderToStaticMarkup(page);
  return root;
}

describe("urgent contact links", () => {
  it("shows the national Poison Control number and dials it with one country code on both directories", () => {
    for (const page of [<EmergencyPage key="emergency" />, <ContactsDirectory key="contacts" departments={DEPARTMENTS} tasks={[]} />]) {
      const root = renderPage(page);
      const link = root.querySelector('a[aria-label^="Call Poison Control"]');
      expect(link?.textContent).toContain("1-800-222-1222");
      expect(link?.getAttribute("href")).toBe("tel:+18002221222");
      expect(root.querySelector('a[href="tel:911"]')).not.toBeNull();
      expect(root.querySelector('a[href="tel:988"]')).not.toBeNull();
    }
  });

  it("answers with the two local lines, and with the animal ERs where every pet link lands", () => {
    const root = renderPage(<EmergencyPage />);
    expect(root.querySelector('a[href="tel:+13016622255"]')?.textContent).toBe("301-662-2255");
    expect(root.querySelector('a[href="tel:+13016628800"]')?.textContent).toBe("301-662-8800");
    const pets = root.querySelector("#pets");
    expect(pets?.querySelector('a[href="tel:+13012008185"]')?.textContent).toBe("301-200-8185");
    expect(pets?.querySelector('a[href="tel:+13016622273"]')?.textContent).toBe("301-662-2273");
  });

  it("shows the Toll House entrance, direct number and official clinic site from the published place", () => {
    const website = "https://www.frederickhealth.org/locations/frederick-health-toll-house-urgent-care/";
    const clinic = clientPlaceBySlug("frederick-health-urgent-care");
    expect(clinic).toMatchObject({ phone: "301-698-8374", address: "501 West 7th St, Suite 104", website });

    const root = renderPage(<EmergencyPage />);
    const section = root.querySelector('section[aria-label="Urgent care"]');
    const call = section?.querySelector('a[href="tel:+13016988374"]');
    expect(call?.textContent).toBe("301-698-8374");
    expect(call?.parentElement?.textContent).toContain("501 West 7th St, Suite 104, Frederick");
    expect(call?.parentElement?.querySelector(`a[href="${website}"]`)).not.toBeNull();
    expect(section?.querySelector('a[href="tel:+12405663300"]')).toBeNull();
  });
});

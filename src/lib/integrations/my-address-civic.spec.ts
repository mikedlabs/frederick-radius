import { describe, expect, it } from "vitest";
import {
  normalizeCityJurisdictionAttrs,
  normalizeRecyclingAttrs,
  normalizeSchoolAttrs,
  normalizeVotingAttrs,
} from "./my-address-civic";

describe("My Address civic lookup normalizers", () => {
  it("normalizes recycling zone attributes", () => {
    expect(
      normalizeRecyclingAttrs({
        LABEL: "Monday A",
        Day: "Monday",
        PICKUP: "1A",
        Color: "Red",
      }),
    ).toMatchObject({
      label: "Monday A",
      day: "Monday",
      pickupCode: "1A",
      color: "Red",
    });
  });

  it("normalizes FCPS elementary, middle, and high school district rows", () => {
    expect(
      normalizeSchoolAttrs("elementary", {
        SCHOOL_1: "Ballenger Creek Elementary",
        ADDRESS: "5250 Kingsbrook Drive",
        CITY: "Frederick, Md",
        TEL_NO: "227-203-1880",
        WEB_ADD: "https://bces.sites.fcps.org/",
      }),
    ).toEqual({
      level: "elementary",
      name: "Ballenger Creek Elementary",
      address: "5250 Kingsbrook Drive, Frederick, Md",
      phone: "227-203-1880",
      website: "https://bces.sites.fcps.org/",
    });

    expect(
      normalizeSchoolAttrs("high", {
        SCHOOL: "Brunswick High",
        ADDRESS: "101 Cummings Avenue",
        CITY: "Brunswick, Md",
        TEL_NO: "227-203-3200",
        WEB_ADD: "https://bhs.sites.fcps.org/",
      }),
    ).toMatchObject({
      level: "high",
      name: "Brunswick High",
    });
  });

  it("normalizes voting precinct, polling place, and elected districts", () => {
    expect(
      normalizeVotingAttrs({
        PRECINCT: "20-001",
        ED_NAME: "LEWISTOWN",
        POLL_NAME: "Lewistown Elementary School",
        POLL_ADDRE: "11119 Hessong Bridge Road",
        CITY: "Thurmont",
        ZIP_CODE: "21788",
        COUNCIL_DIST: "5",
        LEGIS_DIST: "04",
        CONG_DIST: "6",
      }),
    ).toMatchObject({
      precinct: "20-001",
      pollingPlace: "Lewistown Elementary School",
      pollingAddress: "11119 Hessong Bridge Road, Thurmont, 21788",
      countyCouncilDistrict: "5",
      legislativeDistrict: "04",
      congressionalDistrict: "6",
    });
  });

  it("identifies City of Frederick NAC, bulk trash week, and Council district", () => {
    expect(
      normalizeCityJurisdictionAttrs(
        { DISTRICT: "1" },
        { NAC: "11", TRASH_WEEK: "1-3" },
      ),
    ).toMatchObject({
      inCityLimits: true,
      councilDistrict: "1",
      nac: "11",
      bulkTrashWeek: "1-3",
    });

    expect(normalizeCityJurisdictionAttrs(null, null).inCityLimits).toBe(false);
  });
});

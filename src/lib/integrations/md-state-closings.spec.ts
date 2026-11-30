import { describe, expect, it } from "vitest";
import { normalizeMarylandStateClosings } from "./md-state-closings";

const NOW = new Date("2026-11-29T20:00:00.000Z");

describe("Maryland State Closings integration", () => {
  it("reports calm normal operations when Frederick has NO ALERTS", () => {
    const result = normalizeMarylandStateClosings(
      {
        features: [
          {
            attributes: {
              "SDE.StateClosures.county": "Allegany",
              "SDE.CountyAlerts.Alert": "NO ALERTS",
              "SDE.CountyAlerts.Active": "No",
            },
          },
          {
            attributes: {
              "SDE.StateClosures.county": "Frederick",
              "SDE.CountyAlerts.County": "Frederick",
              "SDE.CountyAlerts.Alert": "NO ALERTS",
              "SDE.CountyAlerts.Active": "No",
              "SDE.CountyAlerts.URL":
                "https://dbm.maryland.gov/employees/Pages/WeatherRel.aspx#moreinfo",
            },
          },
        ],
      },
      NOW,
    );

    expect(result).toMatchObject({
      county: "Frederick",
      available: true,
      active: false,
      alertLabel: "Normal operations",
    });
  });

  it("flags an active winter weather release for Frederick County", () => {
    const result = normalizeMarylandStateClosings(
      {
        features: [
          {
            attributes: {
              "SDE.StateClosures.county": "Frederick",
              "SDE.StateClosures.Title": "Liberal Leave in Effect",
              "SDE.StateClosures.Description":
                "State offices in Frederick County are open with liberal leave due to snow.",
              "SDE.StateClosures.Active": "Yes",
              "SDE.CountyAlerts.Alert": "Liberal Leave",
              "SDE.CountyAlerts.Active": "Yes",
            },
          },
        ],
      },
      NOW,
    );

    expect(result).toMatchObject({
      available: true,
      active: true,
      alertLabel: "Liberal Leave in Effect",
      description:
        "State offices in Frederick County are open with liberal leave due to snow.",
    });
  });
});

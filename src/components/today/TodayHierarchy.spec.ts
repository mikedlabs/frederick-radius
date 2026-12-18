import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TodayGeographicDoorwayView } from "./TodayGeographicDoorway";

const todayPage = readFileSync("src/app/(app)/today/page.tsx", "utf8");
const todayAsk = readFileSync("src/components/today/TodayAsk.tsx", "utf8");
const todayMasthead = readFileSync("src/components/today/TodayMasthead.tsx", "utf8");
const geographicDoorway = readFileSync("src/components/today/TodayGeographicDoorway.tsx", "utf8");
const globalCss = readFileSync("src/app/globals.css", "utf8");

describe("Today decision hierarchy", () => {
  const renderedPage = todayPage.slice(todayPage.indexOf("<EventSheetBoundary"));

  it("progressively enhances real event and place links without replacing their anchors", () => {
    const eventOpen = renderedPage.indexOf("<EventSheetBoundary fetchMissing");
    const placeOpen = renderedPage.indexOf("<PlaceSheetBoundary fetchMissing>");
    const placeClose = renderedPage.indexOf("</PlaceSheetBoundary>");
    const eventClose = renderedPage.indexOf("</EventSheetBoundary>");

    expect(todayPage).toContain(
      'import PlaceSheetBoundary from "@/components/place/PlaceSheetBoundary"',
    );
    expect(eventOpen).toBe(0);
    expect(placeOpen).toBeGreaterThan(eventOpen);
    expect(placeClose).toBeGreaterThan(placeOpen);
    expect(eventClose).toBeGreaterThan(placeClose);
  });

  it("puts the single weather glance before the visual outing guides, place and event answers", () => {
    const weather = renderedPage.indexOf("<TodayMasthead");
    const lead = renderedPage.indexOf("{decisionLead}");
    const photo = renderedPage.indexOf("<TodayGeographicDoorway guidePhotos=");
    const events = renderedPage.indexOf("{whatsOn}");

    expect(weather).toBeGreaterThan(-1);
    expect(renderedPage.match(/<TodayMasthead\b/g)).toHaveLength(1);
    expect(todayMasthead.match(/<section data-today-weather/g)).toHaveLength(1);
    expect(renderedPage.match(/<TodayCard density="masthead"\s*\//g)).toHaveLength(1);
    expect(photo).toBeGreaterThan(weather);
    expect(lead).toBeGreaterThan(photo);
    expect(lead).toBeGreaterThan(weather);
    expect(events).toBeLessThan(photo);
    expect(events).toBeLessThan(lead);
    expect(events).toBeGreaterThan(weather);
  });

  it("lets the owned scene and current local answers lead one utility deck after news", () => {
    const doorway = renderedPage.indexOf("<TodayGeographicDoorway guidePhotos=");
    const lead = renderedPage.indexOf("{decisionLead}");
    const events = renderedPage.indexOf("{whatsOn}");
    const news = renderedPage.indexOf("<LocalNewsBrief");
    const explore = renderedPage.indexOf('aria-labelledby="today-explore-heading"');
    const shortcuts = renderedPage.indexOf("<TodayQuickNeeds section=\"services\"><CravingStrip /></TodayQuickNeeds>");

    expect(doorway).toBeGreaterThan(-1);
    expect(doorway).toBeLessThan(shortcuts);
    expect(doorway).toBeGreaterThan(events);
    expect(doorway).toBeLessThan(lead);
    expect(events).toBeLessThan(lead);
    expect(news).toBeGreaterThan(lead);
    expect(explore).toBeGreaterThan(news);
    expect(shortcuts).toBeGreaterThan(explore);
    expect(renderedPage.match(/<TodayQuickNeeds\b/g)).toHaveLength(2);
    expect(renderedPage.indexOf('<TodayQuickNeeds section="primary"')).toBeLessThan(events);
    expect(renderedPage.slice(explore, renderedPage.indexOf("</section>", explore))).toContain(
      "<TodayQuickNeeds section=\"services\"><CravingStrip /></TodayQuickNeeds>",
    );
    expect(renderedPage.match(/<CravingStrip\b/g)).toHaveLength(1);

    const utilityDoors = todayAsk.slice(todayAsk.indexOf("export function TodayQuickNeeds"));
    expect(utilityDoors).toContain("showShortcuts = true");
    expect(utilityDoors).toContain("{showShortcuts ? <div");
    expect(utilityDoors.match(/<Link\b/g)).toHaveLength(5);
    expect(utilityDoors).toContain('href="/today/two-hours-downtown"');
    for (const href of ["/amenities", "/contacts"]) {
      expect(utilityDoors).toContain(`href="${href}"`);
    }
    expect(utilityDoors).toContain("href={openHref}");
    expect(utilityDoors).toContain("/open-now?in=");
    expect(utilityDoors).toContain("href={planHref}");
    expect(utilityDoors).toContain('encodeURIComponent("Plan the next two hours")');
    expect(utilityDoors).toContain("scopeToParam(scope)");
    for (const label of ["Open now", "Public essentials", "Plan a few hours", "Local services"]) {
      expect(utilityDoors.split(label)).toHaveLength(2);
    }
    expect(utilityDoors).toContain("<BrowsePlacesDisclosure embedded>{children}</BrowsePlacesDisclosure>");
  });

  it("keeps the heading independent of streamed weather and removes duplicate entry controls above the local photograph", () => {
    const title = todayMasthead.indexOf("<h1");
    const weather = todayMasthead.indexOf("<section data-today-weather");
    const doorway = renderedPage.indexOf("<TodayGeographicDoorway guidePhotos=");

    expect(title).toBeGreaterThan(-1);
    expect(weather).toBeGreaterThan(title);
    expect(todayMasthead).not.toContain("<Suspense");
    expect(renderedPage).toMatch(/weather=\{\s*<Suspense/);
    expect(renderedPage).not.toContain("data-today-entry-controls");
    expect(doorway).toBeGreaterThan(renderedPage.indexOf("<TodayMasthead"));
  });

  it("uses exact local scenes and scoped task links without promoting unreviewed merchants", () => {
    const photos = renderToStaticMarkup(createElement(TodayGeographicDoorwayView));
    expect(photos).toContain(encodeURIComponent("/images/places/carillon-sunset.jpg"));
    expect(photos).toContain(encodeURIComponent("/images/seasons/spring/010.jpg"));
    expect(photos.match(/data-today-geographic-place=/g)).toHaveLength(2);
    for (const category of ["food", "outside"]) {
      expect(photos).toContain(`href="/nearby?c=${category}&amp;in=county&amp;returnTo=%2Ftoday%3Fin%3Dcounty"`);
    }
    expect(photos).not.toMatch(/Find pizza|pizza-preparation|Zoe|Sabor|api\/place-photo/);
    for (const scope of ["town:mount-airy", "nearme"] as const) {
      const scoped = renderToStaticMarkup(createElement(TodayGeographicDoorwayView, { scope }));
      expect(scoped).not.toContain("data-today-geographic-place");
      expect(scoped).not.toContain("<img");
      expect(scoped.match(/data-today-discovery-action=/g)).toHaveLength(2);
      expect(scoped).toContain(`in=${scope === "nearme" ? "nearme" : "mount-airy"}`);
    }
    expect(geographicDoorway).not.toContain("useTodayPlacePhoto");
    expect(todayMasthead).not.toContain("<Image");
    expect(renderedPage.match(/\{decisionLead\}/g)).toHaveLength(1);
    expect(renderedPage).toContain("initialScope={initialScope}");
    expect(renderedPage).not.toContain("TodayGeographicDoorwayPending");
    expect(renderedPage.indexOf("<TodayGeographicDoorway guidePhotos=")).toBeLessThan(renderedPage.indexOf("{decisionLead}"));
    const placeAnswer = renderedPage.slice(
      renderedPage.indexOf('<div aria-label="Places for your area"'),
      renderedPage.indexOf("<LocalNewsBrief"),
    );
    expect(placeAnswer).toContain("{decisionLead}");
    expect(placeAnswer).not.toContain("<TodayGeographicDoorway");
  });

  it("puts the single Plan tonight link with Quick needs after events and news", () => {
    const events = renderedPage.indexOf("{whatsOn}");
    const news = renderedPage.indexOf("<LocalNewsBrief");
    const explore = renderedPage.indexOf('<section aria-labelledby="today-explore-heading"');
    expect(events).toBeGreaterThan(-1);
    expect(news).toBeGreaterThan(events);
    expect(explore).toBeGreaterThan(news);
    const exploreContent = renderedPage.slice(explore, renderedPage.indexOf("</section>", explore));
    const quickNeeds = exploreContent.indexOf("</TodayQuickNeeds>");
    expect(quickNeeds).toBeGreaterThan(-1);
    expect(exploreContent.indexOf("<TodayPlanTonightLink />")).toBeGreaterThan(quickNeeds);
    expect(renderedPage.match(/<TodayPlanTonightLink\b/g)).toHaveLength(1);
  });

  it("keeps confirmed saved choices visible with the recommendation after events", () => {
    const lead = renderedPage.indexOf("{decisionLead}");
    const saved = renderedPage.indexOf("<FromYourSaved />");
    const events = renderedPage.indexOf("{whatsOn}");
    const planRest = renderedPage.indexOf('title="Plan the rest"');
    expect(saved).toBeGreaterThan(lead);
    expect(saved).toBeGreaterThan(events);
    expect(saved).toBeLessThan(planRest);
    expect(renderedPage.match(/<FromYourSaved\b/g)).toHaveLength(1);
    expect(renderedPage.slice(planRest)).not.toContain("<FromYourSaved");
  });

  it("does not stack a second weather-safety panel below the active alert", () => {
    expect(renderedPage).toContain("<CivicAlerts compact />");
    expect(renderedPage).not.toContain("<WeatherNeeds");
  });

  it("keeps alerts first and the photograph below the masthead", () => {
    const alerts = renderedPage.indexOf("<CivicAlerts compact />");
    const masthead = renderedPage.indexOf("<TodayMasthead");
    const photo = renderedPage.indexOf("<TodayGeographicDoorway guidePhotos=");
    const weather = renderedPage.indexOf('<TodayCard density="masthead"');

    expect(masthead).toBeGreaterThan(alerts);
    expect(photo).toBeGreaterThan(masthead);
    expect(weather).toBeLessThan(photo);
    // The retired Fair campaign and moments no longer have a slot on Today.
    expect(todayPage).not.toMatch(/TodayFairFeature|fairPromotionPhase|fair-promotion|MomentSpotlight/);
  });

  it("gives each part of the briefing one purpose", () => {
    const decide = renderedPage.indexOf("data-today-briefing");
    const follow = renderedPage.indexOf("data-today-events");
    const plan = renderedPage.indexOf('title="Plan the rest"');

    expect(decide).toBeGreaterThan(-1);
    expect(follow).toBeGreaterThan(-1);
    expect(follow).toBeLessThan(decide);
    expect(renderedPage.match(/\{whatsOn\}/g)).toHaveLength(1);
    expect(renderedPage).not.toContain("<DashboardPicks");
    const disclosure = renderedPage.match(/<details [^>]*data-today-transport>([\s\S]*?)<\/details>/)?.[1];
    expect(disclosure).toContain("Getting around");
    expect(disclosure?.match(/href="[^"]+"/g)).toEqual([
      'href="/parking"', 'href="/transit"',
    ]);
    expect(disclosure?.match(/prefetch=\{false\}/g)).toHaveLength(2);
    expect(todayAsk).toContain('href="/today/two-hours-downtown"');
    expect(todayPage).not.toContain("TodayTransit");
    expect(renderedPage).not.toContain('label="Follow the day"');
    expect(plan).toBeGreaterThan(follow);
  });

  it("keeps the town-aware place answer mounted instead of replacing it with an event", () => {
    const decisionStart = todayPage.indexOf("const decisionLead =");
    const decisionEnd = todayPage.indexOf(
      "const availableToday =",
      decisionStart,
    );
    const decision = todayPage.slice(decisionStart, decisionEnd);

    expect(decision).toContain(
      "fallback={<OpenPlaceLead rows={baseDaypartRows} note={null} countyConfirmedOpenCount={countyConfirmedOpenCount} />}",
    );
    expect(decision).toContain("<WeatherAwareOpenPlaceLead");
    expect(decision).not.toContain("<TodayDecisionLead");
    expect(decision).not.toContain("eventsPromise={eventsPromise}");
    expect(decision).not.toMatch(
      /<(?:OnNowBand|TomorrowPreview)\b/,
    );
  });

  it("uses the same scoped visual shortlist for server paint and recovery", () => {
    const eventsStart = todayPage.indexOf("async function WhatsOn");
    const events = todayPage.slice(eventsStart);

    expect(eventsStart).toBeGreaterThan(-1);
    expect(events).toContain("event.municipality === town");
    expect(events).toMatch(/selectTodayEvents\(pool,\s*now,\s*3,\s*[^;]+,\s*"cards",?\s*\);/);
    expect(events).toContain("selectTomorrowEvent(pool, now, events)");
    expect(events).toContain('venuePhotos: "free-reviewed"');
    expect(events).toContain("initialResponse={initialResponse} scoped");
    expect(events).not.toContain("Some event sources are still updating.");
  });

  it("puts current utilities inside the optional plan chapter", () => {
    const availableStart = todayPage.indexOf("const availableToday =");
    const availableEnd = todayPage.indexOf("const whatsOn =", availableStart);
    const available = todayPage.slice(availableStart, availableEnd);

    expect(available.indexOf("<OnNowBand")).toBeGreaterThan(-1);
  });

  it("hides the optional plan chapter when every time-gated child is empty", () => {
    expect(todayPage).toContain('title="Plan the rest"');
    expect(todayPage).toContain('storageKey="fr.today.plan-rest"');
    expect(todayPage).toContain(
      'className="today-plan-rest today-disclosure mt-8 border-t pt-2',
    );
    expect(globalCss).toContain(
      ".today-plan-rest:not(:has([data-today-plan-rest-content]))",
    );
    expect(todayPage).toContain("<WeatherSafeGoldenHour");
    expect(todayPage).toContain("<TomorrowPreview");
  });

  it("renders the location-aware DaypartNeeds implementation once and removes its lower duplicate", () => {
    expect(todayPage.match(/<DaypartNeeds\b/g)).toHaveLength(1);
    expect(todayPage).toContain('variant="brief"');
    expect(todayPage).toContain("countyConfirmedOpenCount={countyConfirmedOpenCount}");
    expect(todayPage).not.toContain('label="Right now"');
  });

  it("keeps low-value repeated discovery rails off the briefing", () => {
    expect(todayPage).not.toContain('title="More local guides"');
    expect(todayPage).toContain("<MastheadNotes");
    expect(todayPage).not.toMatch(
      /<(?:TodayLocalGuides|PoolsToday|KeysScore|LocalSportsScoreboard|CuratedPicks|WorthALook|TasteNudge|EmergencyPrompt|VisitorStayPrompt|PartnerAppsRow|ToolboxTeaser)\b/,
    );
  });

  it("makes both guides visible in the local doorway and preserves the selected area on return", () => {
    const html = renderToStaticMarkup(createElement(TodayGeographicDoorwayView, {
      scope: "town:mount-airy",
      returnTo: "/today?in=mount-airy#find-radius",
    }));
    expect(html).toContain('aria-label="Local outings"');
    for (const path of ["weekend", "two-hours-downtown"]) {
      expect(html).toContain(`href="/today/${path}?returnTo=%2Ftoday%3Fin%3Dmount-airy%23local-outings"`);
    }
    expect(html).not.toContain("<img");
  });

  it("uses the upper decision surface instead of repeating the Toolbox teaser", () => {
    expect(renderedPage).not.toContain("<TodayAsk");
    expect(todayPage).not.toContain("<BrowsePlacesDisclosure");
    expect(todayPage).toContain("<CravingStrip");
    expect(todayPage).not.toContain("ToolboxTeaser");
  });
});

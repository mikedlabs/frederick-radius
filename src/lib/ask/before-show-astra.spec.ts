import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventWithMeta } from "@/lib/loaders/events";
import { interpretBeforeShowAstra, isBeforeShowAstraPreviewRequest } from "./before-show-astra";

const mocks = vi.hoisted(() => ({ generate: vi.fn(), reserve: vi.fn(), model: vi.fn(() => "mock-direct-responses") }));
vi.mock("ai", () => ({ generateText: mocks.generate, tool: (config: unknown) => config }));
vi.mock("@ai-sdk/openai", () => ({ openai: { responses: mocks.model } }));
vi.mock("./runtime-budget", async original => ({
  ...await original<typeof import("./runtime-budget")>(), reserveAskModelCall: mocks.reserve,
}));

const now = new Date("2026-12-11T17:00:00.000Z");
const event = {
  slug: "winter-concert", title: "Winter Concert", starts_at: "2026-12-11T19:00:00-05:00",
  ends_at: "2026-12-11T21:00:00-05:00", timezone: "America/New_York",
  venue_name: "Frederick Theater", address: "20 W Patrick Street", placement: "venue",
  geom: { lat: 39.4142, lng: -77.4126 }, geo_confidence: "exact_address", municipality: "frederick",
  audience: ["adults"], category: "arts-entertainment", source: "seed", is_verified: true,
  source_url: "https://organizer.example/winter-concert", last_verified_at: now.toISOString(),
} as EventWithMeta;
const query = "Could we squeeze a 40-minute dinner in ahead of Winter Concert and reach the venue 10 minutes early?";
const defaults = { eventId: event.slug, mealMinutes: null, arrivalBufferMinutes: null, delayMinutes: null };
const valid = { ...defaults, mealMinutes: "40-minute dinner", arrivalBufferMinutes: "10 minutes early" };
const response = (input: unknown) => ({ toolCalls: [{ toolName: "interpretDinner", input }] });
const run = (question = query, events = [event], complete = true) => interpretBeforeShowAstra(question, events, now, { complete });

describe("Astra pre-show development preview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_TARGET_ENV", "preview");
    vi.stubEnv("ASK_BEFORE_SHOW_ASTRA_PREVIEW", "1");
    vi.stubEnv("ASK_AI_RUNTIME_ENABLED", "1");
    vi.stubEnv("ASK_AI_DAILY_CALL_LIMIT", "3");
    vi.stubEnv("ASK_AI_PROVIDER", "openai");
    vi.stubEnv("OPENAI_API_KEY", "fixture-key");
    vi.stubEnv("ASK_AI_MAX_OUTPUT_TOKENS", "450");
    mocks.reserve.mockResolvedValue({ reserved: true, count: 1 });
    mocks.generate.mockResolvedValue(response(valid));
  });
  afterEach(() => vi.unstubAllEnvs());

  it("reserves one capped direct Responses request and returns parameters with verbatim evidence", async () => {
    expect(await run()).toEqual({ event, inputs: { mealMinutes: 40, arrivalBufferMinutes: 10 },
      evidence: { mealMinutes: "40-minute dinner", arrivalBufferMinutes: "10 minutes early" } });
    expect(mocks.reserve).toHaveBeenCalledOnce();
    expect(mocks.model).toHaveBeenCalledExactlyOnceWith("gpt-6.3-astra");
    expect(mocks.reserve.mock.invocationCallOrder[0]).toBeLessThan(mocks.model.mock.invocationCallOrder[0]);
    expect(mocks.generate).toHaveBeenCalledOnce();
    const call = mocks.generate.mock.calls[0][0];
    expect(call).toMatchObject({ model: "mock-direct-responses", maxRetries: 0, maxOutputTokens: 450,
      abortSignal: expect.any(AbortSignal), providerOptions: { openai: { store: false, parallelToolCalls: false } } });
    expect(JSON.parse(call.prompt)).toEqual({ question: query, offeredEvents: [{ id: event.slug, title: event.title }] });
  });

  it.each([["VERCEL_ENV", "production"], ["VERCEL_TARGET_ENV", "production"], ["ASK_BEFORE_SHOW_ASTRA_PREVIEW", ""],
    ["ASK_AI_RUNTIME_ENABLED", "0"], ["ASK_AI_DAILY_CALL_LIMIT", "0"], ["ASK_AI_PROVIDER", "gateway"], ["OPENAI_API_KEY", ""]])(
    "skips reservations when %s disables this route", async (key, value) => {
      vi.stubEnv(key, value);
      expect(isBeforeShowAstraPreviewRequest(query)).toBe(false);
      expect(await run()).toBeNull();
      expect(mocks.reserve).not.toHaveBeenCalled();
    });

  it("allows only explicit preview or local development; NODE_ENV cannot override hosted production", () => {
    vi.stubEnv("VERCEL_ENV", ""); vi.stubEnv("VERCEL_TARGET_ENV", "");
    vi.stubEnv("NODE_ENV", "development"); expect(isBeforeShowAstraPreviewRequest(query)).toBe(true);
    vi.stubEnv("VERCEL", "1"); expect(isBeforeShowAstraPreviewRequest(query)).toBe(false);
    vi.stubEnv("VERCEL_ENV", "production"); expect(isBeforeShowAstraPreviewRequest(query)).toBe(false);
  });

  it("abstains before reservation for incomplete data, duplicate performances, stale evidence or unrelated terms", async () => {
    expect(await run(query, [event], false)).toBeNull();
    expect(await run(query, [event, { ...event, slug: "second-concert" }])).toBeNull();
    expect(await run(query, [{ ...event, last_verified_at: "2025-12-01T00:00:00Z" }])).toBeNull();
    expect(await run(query, [{ ...event, starts_at: now.toISOString() }])).toBeNull();
    expect(await run(query + " from my house at 27 Private Road")).toBeNull();
    expect(await run("Can I get vegan dinner before Winter Concert?")).toBeNull();
    expect(await run("Could we fit dinner before the show?", [{ ...event, title: "The Show" }])).toBeNull();
    expect(await run("What is the weather at Winter Concert?")).toBeNull();
    expect(mocks.reserve).not.toHaveBeenCalled();
  });

  it("defaults only for absent settings, and converts explicitly requested hours", async () => {
    mocks.generate.mockResolvedValue(response({ ...defaults, mealMinutes: "1 hour for dinner", delayMinutes: "start 15 minutes later" }));
    expect(await run("Could we fit 1 hour for dinner before Winter Concert and start 15 minutes later?")).toMatchObject({
      inputs: { mealMinutes: 60, delayMinutes: 15 }, evidence: { mealMinutes: "1 hour for dinner", delayMinutes: "start 15 minutes later" },
    });
  });

  it.each([null, { ...valid, eventId: null }, { ...valid, eventId: "other-performance" },
    { ...valid, restaurant: "Invented" }, { ...valid, mealMinutes: "30-minute dinner" },
    { ...valid, arrivalBufferMinutes: null }, { ...valid, mealMinutes: "40" }, { ...valid, delayMinutes: "10 minutes early" }])(
    "rejects malformed, ungrounded, omitted and misassigned fields", async choice => {
      mocks.generate.mockResolvedValue(response(choice));
      expect(await run()).toBeNull();
    });

  it("rejects conflicting units, numbers outside the solver bounds, ambiguous roles and repeated instructions", async () => {
    mocks.generate.mockResolvedValue(response({ ...defaults, mealMinutes: "3 hours for dinner" }));
    expect(await run("Can we fit 3 hours for dinner before Winter Concert?")).toBeNull();
    mocks.generate.mockResolvedValue(response({ ...defaults, arrivalBufferMinutes: "10 minutes early" }));
    expect(await run("Can we start dinner 10 minutes early before Winter Concert?")).toBeNull();
    mocks.generate.mockResolvedValue(response({ ...defaults, mealMinutes: "30-minute dinner" }));
    expect(await run("Can we fit a 30-minute dinner and a 50-minute dinner before Winter Concert?")).toBeNull();
    mocks.generate.mockResolvedValue(response({ ...defaults, mealMinutes: "1 hour for dinner" }));
    expect(await run("Can we fit a 1.1 hour for dinner before Winter Concert?")).toBeNull();
  });

  it("uses the local fallback on refusal, multiple tool calls, unavailable budget or provider error", async () => {
    mocks.reserve.mockResolvedValueOnce(null);
    expect(await run()).toBeNull(); expect(mocks.model).not.toHaveBeenCalled();
    mocks.generate.mockResolvedValueOnce({ toolCalls: [] });
    expect(await run()).toBeNull();
    mocks.generate.mockResolvedValueOnce({ toolCalls: [...response(valid).toolCalls, ...response(valid).toolCalls] });
    expect(await run()).toBeNull();
    mocks.generate.mockRejectedValueOnce(new Error("provider unavailable"));
    expect(await run()).toBeNull();
    expect(mocks.generate).toHaveBeenCalledTimes(3);
  });
});

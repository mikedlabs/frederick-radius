import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emergencyPlaces, emergencyRequestKind } from "./emergency";

/** "[pet] the animal ERs" opens a list of sentences that need that help. */
const SECTIONS = readFileSync("tests/fixtures/emergency-sentences.txt", "utf8").split(/^\[/m).slice(1)
  .map((section): [kind: string, sentences: string[]] => [section.slice(0, section.indexOf("]")), section.split("\n").slice(1).filter(Boolean)]);

describe("emergencyRequestKind", () => {
  it.each(SECTIONS)("sorts every sentence of %s", (kind, sentences) => {
    expect(sentences.length).toBeGreaterThan(20);
    expect(sentences.filter((sentence) => (emergencyRequestKind(sentence) ?? "none") !== kind)).toEqual([]);
  });

  it("has sentences for every kind of help", () => {
    expect(SECTIONS.map(([kind]) => kind)).toEqual(["crisis", "human-emergency", "fire", "human-poison", "abuse", "pet", "urgent-care", "none"]);
  });

  it("reads a curly apostrophe like a straight one", () => {
    expect(emergencyRequestKind("she won\u2019t wake up")).toBe("human-emergency");
    expect(emergencyRequestKind("she won't wake up")).toBe("human-emergency");
  });
});

describe("emergencyPlaces", () => {
  const placesFor = (question: string) => emergencyPlaces(question, emergencyRequestKind(question)!);

  it.each(["i want to die", "my husband hits me", "gas leak", "my friend overdosed", "my dog ate chocolate"])("lists no business after %j, because only the number helps", (question) => {
    expect(placesFor(question)).toBeNull();
  });

  it.each([
    ["my baby is not breathing", "emergency room"],
    ["i think i broke my arm", "urgent care"],
  ])("answers %j with the places of %j", (question, search) => {
    expect(placesFor(question)).toBe(search);
  });

  it("keeps the town of an ordinary search for urgent care", () => {
    expect(placesFor("urgent care in brunswick")).toBe("urgent care in brunswick");
  });
});

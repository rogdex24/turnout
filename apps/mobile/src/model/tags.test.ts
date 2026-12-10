import { newcomerBadges, tagLabels } from "./tags";

describe("tagLabels", () => {
  it("names known tags in order and drops unknown ones", () => {
    expect(tagLabels(["skill:beginner", "mood:chill", "activity:open-mic", "nonsense"]).map((t) => t.label)).toEqual([
      "Beginner-friendly",
      "Open mic",
    ]);
  });
});

describe("newcomerBadges", () => {
  it("keeps only solo-friendly and beginner-friendly, solo first", () => {
    expect(newcomerBadges(["skill:beginner", "activity:quiz", "audience:solo-friendly"]).map((t) => t.label)).toEqual([
      "Solo-friendly",
      "Beginner-friendly",
    ]);
    expect(newcomerBadges(["activity:quiz"])).toEqual([]);
  });
});

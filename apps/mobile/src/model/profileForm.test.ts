import type { MeResponse } from "@turnout/contract/app/me";
import { draftFromMe, EMPTY_DRAFT, hasProblems, saveSteps, validateDraft } from "./profileForm";

const held: Pick<MeResponse, "profile"> = {
  profile: { firstName: "Ananya", gender: "woman", groupPref: "open", photo: { url: "/p", expiresAt: "2026-10-26T10:00:00.000Z" } },
};

describe("validateDraft", () => {
  it("passes a first name, and asks for nothing else", () => {
    expect(validateDraft({ firstName: "Ananya" })).toEqual({});
  });

  it("asks for a missing name", () => {
    const problems = validateDraft(EMPTY_DRAFT);
    expect(problems).toEqual({ firstName: "required" });
    expect(hasProblems(problems)).toBe(true);
  });

  it("treats a name of spaces as missing and a long name as too long", () => {
    expect(validateDraft({ firstName: "   " }).firstName).toBe("required");
    expect(validateDraft({ firstName: "a".repeat(41) }).firstName).toBe("too_long");
    expect(validateDraft({ firstName: "a".repeat(40) }).firstName).toBeUndefined();
  });
});

describe("saveSteps", () => {
  it("round trips: a stored account loads into a form that has nothing to save", () => {
    expect(draftFromMe(held)).toEqual({ firstName: "Ananya" });
    expect(draftFromMe(undefined)).toEqual(EMPTY_DRAFT);
    expect(saveSteps(draftFromMe(held), held)).toEqual([]);
  });

  it("sends the trimmed first name alone, so a stored gender and photo stay as they are", () => {
    expect(saveSteps({ firstName: " Ananya K " }, held)).toEqual([{ call: "profile", body: { firstName: "Ananya K" } }]);
    expect(saveSteps({ firstName: "Ananya" }, undefined)).toEqual([{ call: "profile", body: { firstName: "Ananya" } }]);
  });
});

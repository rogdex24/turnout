import type { MeResponse } from "@turnout/contract/app/me";
import { draftFromMe, EMPTY_DRAFT, hasProblems, type ProfileDraft, saveSteps, validateDraft } from "./profileForm";

const held: Pick<MeResponse, "profile"> = {
  profile: { firstName: "Ananya", gender: "woman", groupPref: "open", photo: { url: "/p", expiresAt: "2026-10-26T10:00:00.000Z" } },
};

const complete: ProfileDraft = { firstName: "Ananya", gender: "woman" };

describe("validateDraft", () => {
  it("passes a complete form", () => {
    expect(validateDraft(complete, { hasPhoto: true })).toEqual({});
  });

  it("asks for each missing piece", () => {
    const problems = validateDraft(EMPTY_DRAFT, { hasPhoto: false });
    expect(problems).toEqual({ firstName: "required", gender: "required", photo: "required" });
    expect(hasProblems(problems)).toBe(true);
  });

  it("treats a name of spaces as missing and a long name as too long", () => {
    expect(validateDraft({ ...complete, firstName: "   " }, { hasPhoto: true }).firstName).toBe("required");
    expect(validateDraft({ ...complete, firstName: "a".repeat(41) }, { hasPhoto: true }).firstName).toBe("too_long");
    expect(validateDraft({ ...complete, firstName: "a".repeat(40) }, { hasPhoto: true }).firstName).toBeUndefined();
  });
});

describe("the form as the account has it", () => {
  it("round trips: a stored account loads into a form that has nothing to save", () => {
    expect(draftFromMe(held)).toEqual(complete);
    expect(draftFromMe(undefined)).toEqual(EMPTY_DRAFT);
    expect(saveSteps(draftFromMe(held), held, false)).toEqual([]);
  });
});

describe("saveSteps", () => {
  it("a new member sends the profile, then the photo", () => {
    expect(saveSteps(complete, undefined, true)).toEqual([
      { call: "profile", body: { firstName: "Ananya", gender: "woman", groupPref: "open" } },
      { call: "photo" },
    ]);
  });

  it("leaves out what the account already holds", () => {
    expect(saveSteps({ ...complete, firstName: "Ananya K" }, held, false)).toEqual([
      { call: "profile", body: { firstName: "Ananya K", gender: "woman", groupPref: "open" } },
    ]);
  });

  it("sends only the photo when only the photo changed", () => {
    expect(saveSteps(complete, held, true)).toEqual([{ call: "photo" }]);
  });

  // The women-only choice left with go-together; an account that still holds it is set back to open on its next save.
  it("always sends an open group preference", () => {
    const womenOnly = { profile: { ...held.profile, groupPref: "women_only" as const } };
    expect(saveSteps(complete, womenOnly, false)).toEqual([
      { call: "profile", body: { firstName: "Ananya", gender: "woman", groupPref: "open" } },
    ]);
  });
});

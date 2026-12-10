import type { MeResponse } from "@turnout/contract/app/me";
import { FIRST_NAME_MAX, type Gender } from "@turnout/contract/profile";

/** What the profile form holds while a person types. The photo is kept apart: it is a file, not a field. */
export interface ProfileDraft {
  firstName: string;
  gender: Gender | null;
}

export const EMPTY_DRAFT: ProfileDraft = { firstName: "", gender: null };

/** The form as the account has it now, or empty for a new member. */
export function draftFromMe(me: Pick<MeResponse, "profile"> | undefined): ProfileDraft {
  if (me === undefined) return EMPTY_DRAFT;
  return { firstName: me.profile.firstName ?? "", gender: me.profile.gender };
}

export type FieldProblem = "required" | "too_long";

export interface DraftProblems {
  firstName?: FieldProblem;
  gender?: "required";
  photo?: "required";
}

export interface ValidationContext {
  /** The account already has a photo, or one is picked and waiting to upload. */
  hasPhoto: boolean;
}

/** What is wrong with the form before anything is sent. An empty object means it can be saved. */
export function validateDraft(draft: ProfileDraft, { hasPhoto }: ValidationContext): DraftProblems {
  const problems: DraftProblems = {};
  const name = draft.firstName.trim();
  if (name === "") problems.firstName = "required";
  else if (name.length > FIRST_NAME_MAX) problems.firstName = "too_long";
  if (draft.gender === null) problems.gender = "required";
  if (!hasPhoto) problems.photo = "required";
  return problems;
}

export function hasProblems(problems: DraftProblems): boolean {
  return Object.keys(problems).length > 0;
}

/**
 * One call to the server. `photo` carries nothing: the file is read where it lives, at upload time. PATCH /me/profile still takes a
 * group preference, which the app no longer asks for, so it always sends `open`.
 */
export type SaveStep = { call: "profile"; body: { firstName: string; gender: Gender; groupPref: "open" } } | { call: "photo" };

/** The calls a save needs, in order: the profile fields, then the photo. Anything the account already holds is left out. Call it on the draft that passed `validateDraft`. */
export function saveSteps(draft: ProfileDraft, me: Pick<MeResponse, "profile"> | undefined, hasNewPhoto: boolean): SaveStep[] {
  const steps: SaveStep[] = [];
  const firstName = draft.firstName.trim();
  const gender = draft.gender;
  if (gender !== null) {
    const held = me?.profile;
    if (held?.firstName !== firstName || held.gender !== gender || held.groupPref !== "open") {
      steps.push({ call: "profile", body: { firstName, gender, groupPref: "open" } });
    }
  }
  if (hasNewPhoto) steps.push({ call: "photo" });
  return steps;
}

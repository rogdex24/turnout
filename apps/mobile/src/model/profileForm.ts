import type { MeResponse } from "@turnout/contract/app/me";
import { FIRST_NAME_MAX } from "@turnout/contract/profile";

/** What the profile form holds while a person types. The guide asks for a first name only. */
export interface ProfileDraft {
  firstName: string;
}

export const EMPTY_DRAFT: ProfileDraft = { firstName: "" };

/** The form as the account has it now, or empty for a new member. */
export function draftFromMe(me: Pick<MeResponse, "profile"> | undefined): ProfileDraft {
  return { firstName: me?.profile.firstName ?? "" };
}

export type FieldProblem = "required" | "too_long";

export interface DraftProblems {
  firstName?: FieldProblem;
}

/** What is wrong with the form before anything is sent. An empty object means it can be saved. */
export function validateDraft(draft: ProfileDraft): DraftProblems {
  const name = draft.firstName.trim();
  if (name === "") return { firstName: "required" };
  if (name.length > FIRST_NAME_MAX) return { firstName: "too_long" };
  return {};
}

export function hasProblems(problems: DraftProblems): boolean {
  return Object.keys(problems).length > 0;
}

/** One call to the server: PATCH /me/profile with the first name alone, which leaves a stored gender and photo as they are. */
export type SaveStep = { call: "profile"; body: { firstName: string } };

/** The calls a save needs: none when the account already holds this name. Call it on a draft that passed `validateDraft`. */
export function saveSteps(draft: ProfileDraft, me: Pick<MeResponse, "profile"> | undefined): SaveStep[] {
  const firstName = draft.firstName.trim();
  return me?.profile.firstName === firstName ? [] : [{ call: "profile", body: { firstName } }];
}

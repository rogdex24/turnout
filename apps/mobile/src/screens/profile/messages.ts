import type { SaveError } from "@/api/saveProfile";
import { profile } from "@/copy/profile";
import type { DraftProblems } from "@/model/profileForm";
import type { ProfileErrors } from "./ProfileView";

/** What the form is told is wrong before anything is sent. */
export function problemsToErrors(problems: DraftProblems): ProfileErrors {
  if (!problems.firstName) return {};
  return { firstName: problems.firstName === "too_long" ? profile.firstName.errors.tooLong : profile.firstName.errors.required };
}

/**
 * Where a failed save is said. A name the server refused goes next to the field; a failure with nothing to say about it (offline,
 * a server fault, too many tries) goes above the Save button.
 */
export function saveErrorToErrors({ reason }: SaveError): ProfileErrors {
  if (reason.kind === "offline") return { form: profile.errors.offline };
  if (reason.kind === "validation") return { firstName: profile.firstName.errors.rejected };
  if (reason.kind === "rate_limited") return { form: profile.errors.rateLimited };
  return { form: profile.errors.server };
}

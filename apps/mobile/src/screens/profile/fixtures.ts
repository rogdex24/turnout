import type { MeResponse } from "@turnout/contract/app/me";
import { meFixture } from "@/providers/testing";

/** A member who has just signed in: nothing on the account yet. */
export function newMember(): MeResponse {
  return meFixture({
    profile: { firstName: null, gender: null, groupPref: "open", photo: null },
  });
}

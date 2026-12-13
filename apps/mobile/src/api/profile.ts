import type { QueryClient } from "@tanstack/react-query";
import { type ConsentResponse, consentResponseSchema, type MeResponse, meResponseSchema } from "@turnout/contract/app/me";
import type { Gender, GroupPref } from "@turnout/contract/profile";
import type { ApiClient } from "./client";
import { queryKeys } from "./keys";

export function postConsent(api: ApiClient, noticeVersion: string): Promise<ConsentResponse> {
  return api.request({ method: "POST", path: "/me/consent", body: { noticeVersion }, schema: consentResponseSchema });
}

/** The guide sends the first name alone; gender and group type stay optional for the parked go-together flow. */
export interface ProfileBody {
  firstName: string;
  gender?: Gender;
  groupPref?: GroupPref;
}

/** PATCH /me/profile answers with the whole `me`. */
export function patchProfile(api: ApiClient, body: ProfileBody): Promise<MeResponse> {
  return api.request({ method: "PATCH", path: "/me/profile", body, schema: meResponseSchema });
}

/** Writes what the server just accepted into the cached `me`, so the gates and the screens see it without another round trip. */
export function updateCachedMe(queryClient: QueryClient, change: (me: MeResponse) => MeResponse): void {
  queryClient.setQueryData<MeResponse>(queryKeys.me(), (me) => (me === undefined ? me : change(me)));
}

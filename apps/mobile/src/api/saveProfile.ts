import type { QueryClient } from "@tanstack/react-query";
import { type ApiError, isApiError } from "../model/apiError";
import type { SaveStep } from "../model/profileForm";
import type { ApiClient } from "./client";
import { patchProfile, updateCachedMe } from "./profile";

/** A save that stopped at one call. The calls before it went through and are in the cached `me`. */
export class SaveError extends Error {
  constructor(
    readonly step: SaveStep["call"],
    readonly reason: ApiError,
  ) {
    super(`${step}: ${reason.code ?? reason.kind}`);
    this.name = "SaveError";
  }
}

export interface SaveEnv {
  api: ApiClient;
  queryClient: QueryClient;
}

/** Makes the calls of a save in order and keeps the cached `me` current after each, so the router leaves onboarding by itself. */
export async function runSave({ api, queryClient }: SaveEnv, steps: readonly SaveStep[]): Promise<void> {
  for (const step of steps) {
    try {
      const me = await patchProfile(api, step.body);
      updateCachedMe(queryClient, () => me);
    } catch (error) {
      if (isApiError(error)) throw new SaveError(step.call, error);
      throw error;
    }
  }
}

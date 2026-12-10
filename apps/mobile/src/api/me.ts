import type { Query, QueryFunctionContext } from "@tanstack/react-query";
import {
  type DeleteAccountRequest,
  type DeleteCodeResponse,
  deleteCodeResponseSchema,
  type MeResponse,
  meResponseSchema,
} from "@turnout/contract/app/me";
import { z } from "zod";
import { offlineError } from "../model/apiError";
import type { ApiClient } from "./client";
import type { Connectivity } from "./connectivity";
import { queryKeys } from "./keys";

export function fetchMe(api: ApiClient): Promise<MeResponse> {
  return api.request({ path: "/me", schema: meResponseSchema });
}

/** How long a start with no saved `me` waits for the server before the gate shows the retry screen. */
export const ME_START_DEADLINE_MS = 8_000;

/**
 * The signed-in member. The gates read it, so it is also kept on disk (encrypted) and a start without a network still routes. With
 * nothing saved the splash waits on it, so a server that does not answer within the deadline counts as offline: the query pauses and
 * the gate shows the retry screen, instead of holding the splash through a dead network's timeouts and retries.
 */
export const meQuery = (api: ApiClient, connectivity: Connectivity) => ({
  queryKey: queryKeys.me(),
  queryFn: ({ client }: QueryFunctionContext) => {
    const request = fetchMe(api);
    if (client.getQueryData(queryKeys.me()) !== undefined) return request;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        connectivity.report(false);
        reject(offlineError());
      }, ME_START_DEADLINE_MS);
    });
    return Promise.race([request, deadline]).finally(() => clearTimeout(timer));
  },
});

/** While the handle check is pending, `me` is asked again every minute so the strip clears or changes without a restart. */
export const HANDLE_POLL_MS = 60_000;

export function meRefetchInterval(query: Pick<Query<MeResponse>, "state">): number | false {
  return query.state.data?.handle.state === "pending" ? HANDLE_POLL_MS : false;
}

/** POST /me/delete-code: sends a code on WhatsApp to the member's own number. */
export function requestDeleteCode(api: ApiClient): Promise<DeleteCodeResponse> {
  return api.request({ method: "POST", path: "/me/delete-code", body: {}, schema: deleteCodeResponseSchema });
}

/** DELETE /me with the code from the number: 204, and every token of this account stops working. */
export function deleteAccount(api: ApiClient, body: DeleteAccountRequest): Promise<void> {
  return api.request({ method: "DELETE", path: "/me", body, schema: z.void() }).then(() => undefined);
}

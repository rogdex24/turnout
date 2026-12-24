import { type OrganiserDetail, organiserDetailSchema } from "@turnout/contract/events";
import type { ApiClient } from "./client";
import { queryKeys } from "./keys";

/** GET /api/organisers/:id, public. 404 for a host with no listed event, which the screen reads as "not found". */
export function fetchOrganiser(api: ApiClient, organiserId: string): Promise<OrganiserDetail> {
  return api.request({
    root: "origin",
    path: `/api/organisers/${encodeURIComponent(organiserId)}`,
    schema: organiserDetailSchema,
    auth: false,
  });
}

export const organiserQuery = (api: ApiClient, organiserId: string) => ({
  queryKey: queryKeys.organiser(organiserId),
  queryFn: () => fetchOrganiser(api, organiserId),
});

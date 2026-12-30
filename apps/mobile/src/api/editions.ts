import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { currentEditionsSchema, type Edition, editionSchema } from "@turnout/contract/editions";
import type { ApiClient } from "./client";
import { queryKeys } from "./keys";

/** GET /api/editions/current, public: the picks that are on now. Nothing on Home waits for it. */
export const currentEditionsQuery = (api: ApiClient) =>
  queryOptions({
    queryKey: queryKeys.editionsCurrent(),
    queryFn: async (): Promise<Edition[]> =>
      (await api.request({ root: "origin", path: "/api/editions/current", schema: currentEditionsSchema, auth: false })).editions,
  });

/** GET /api/editions/:slug. It starts from what Home has read, so the screen opens at once, and offline too. */
export const editionQuery = (api: ApiClient, queryClient: QueryClient, slug: string) =>
  queryOptions({
    queryKey: queryKeys.edition(slug),
    queryFn: (): Promise<Edition> =>
      api.request({ root: "origin", path: `/api/editions/${encodeURIComponent(slug)}`, schema: editionSchema, auth: false }),
    initialData: () => queryClient.getQueryData<Edition[]>(queryKeys.editionsCurrent())?.find((edition) => edition.slug === slug),
    initialDataUpdatedAt: () => queryClient.getQueryState(queryKeys.editionsCurrent())?.dataUpdatedAt,
  });

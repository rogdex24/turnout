import { infiniteQueryOptions } from "@tanstack/react-query";
import { reelFeedResponseSchema } from "@turnout/contract/app/reels";
import { z } from "zod";
import type { ApiClient } from "./client";
import { queryKeys } from "./keys";

/** The reels feed (GET /reels), a page at a time on the server's cursor. */
export const reelsQuery = (api: ApiClient) =>
  infiniteQueryOptions({
    queryKey: queryKeys.reels(),
    queryFn: ({ pageParam }) => api.request({ path: "/reels", query: { after: pageParam ?? undefined }, schema: reelFeedResponseSchema }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
  });

/** Saves or unsaves a reel (PUT or DELETE /reels/:reelId/save). 204 the first time and on a repeat. */
export function saveReel(api: ApiClient) {
  return ({ reelId, saved }: { reelId: string; saved: boolean }): Promise<void> =>
    api.request({ method: saved ? "PUT" : "DELETE", path: `/reels/${encodeURIComponent(reelId)}/save`, schema: z.void() });
}

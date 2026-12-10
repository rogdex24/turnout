import { infiniteQueryOptions } from "@tanstack/react-query";
import { reelFeedResponseSchema } from "@turnout/contract/app/reels";
import { z } from "zod";
import type { ApiClient } from "./client";
import { queryKeys } from "./keys";

/**
 * The reels feed (GET /reels), a page at a time on the server's cursor. It keeps the last `maxPages` pages, so a long session
 * neither holds nor refetches every reel it passed. The next page loads two reels before the end, so the reel on screen is always
 * in one of the last two pages and is never the one dropped.
 */
export const reelsQuery = (api: ApiClient) =>
  infiniteQueryOptions({
    queryKey: queryKeys.reels(),
    queryFn: ({ pageParam }) => api.request({ path: "/reels", query: { after: pageParam ?? undefined }, schema: reelFeedResponseSchema }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
    maxPages: 3,
  });

/** Saves or unsaves a reel (PUT or DELETE /reels/:reelId/save). 204 the first time and on a repeat. */
export function saveReel(api: ApiClient) {
  return ({ reelId, saved }: { reelId: string; saved: boolean }): Promise<void> =>
    api.request({ method: saved ? "PUT" : "DELETE", path: `/reels/${encodeURIComponent(reelId)}/save`, schema: z.void() });
}

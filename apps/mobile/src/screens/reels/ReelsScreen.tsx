import { type InfiniteData, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import type { Reel, ReelFeedResponse } from "@turnout/contract/app/reels";
import { type ComponentType, useRef, useState } from "react";
import { telemetry } from "@/analytics";
import { queryKeys } from "@/api/keys";
import { resumeReads } from "@/api/queryClient";
import { reelsQuery, saveReel } from "@/api/reels";
import { isApiError, pendingRead } from "@/model/apiError";
import { useDeps } from "@/providers/AppProviders";
import { useHeldError } from "@/providers/useHeldError";
import type { EventPageProps } from "./ReelPage";
import { type ReelsList, ReelsView } from "./ReelsView";

export interface ReelsScreenProps {
  /** The show's page for the swipe to the left, with a way back to the reel. */
  EventPage: ComponentType<EventPageProps>;
  /** False while another tab or screen is in front: no reel plays. */
  playing?: boolean;
}

type Feed = InfiniteData<ReelFeedResponse, string | null>;

const withSaved = (feed: Feed | undefined, reelId: string, saved: boolean): Feed | undefined =>
  feed && {
    ...feed,
    pages: feed.pages.map((page) => ({ ...page, reels: page.reels.map((r) => (r.id === reelId ? { ...r, saved } : r)) })),
  };

/**
 * The Reels tab on live data: the feed from GET /reels, and the heart. The heart shows the member's latest wish at once and keeps
 * it through refetches. Each reel has at most one request out: a change made meanwhile is sent when it settles, so a late PUT
 * never lands after the DELETE that followed it. When a request fails the wish is dropped and the feed is read again.
 */
export function ReelsScreen({ EventPage, playing = true }: ReelsScreenProps) {
  const { api, prefs } = useDeps();
  const queryClient = useQueryClient();
  const feed = useInfiniteQuery(reelsQuery(api));
  // The saved state each reel should end in, shown over the feed until its requests have settled.
  const [wants, setWants] = useState<ReadonlyMap<string, boolean>>(new Map());
  // The reels with a request out, and the latest wish for each.
  const sending = useRef(new Map<string, boolean>());

  const settle = (reelId: string) =>
    setWants((was) => {
      const next = new Map(was);
      next.delete(reelId);
      return next;
    });

  const send = async (reelId: string, saved: boolean) => {
    sending.current.set(reelId, saved);
    let sent = saved;
    let ok = false;
    let signedOut = false;
    for (;;) {
      ok = await saveReel(api)({ reelId, saved: sent }).then(
        () => true,
        (error: unknown) => {
          signedOut = isApiError(error) && error.kind === "unauthorised";
          return false;
        },
      );
      const latest = sending.current.get(reelId) ?? sent;
      // A new request belongs to whoever is signed in when it is made, and this wish was the last person's.
      if (signedOut || latest === sent) break;
      sent = latest;
    }
    sending.current.delete(reelId);
    if (ok) queryClient.setQueryData<Feed>(queryKeys.reels(), (old) => withSaved(old, reelId, sent));
    settle(reelId);
    // The server may or may not have taken it: read the real state.
    if (!ok) void queryClient.invalidateQueries({ queryKey: queryKeys.reels() });
  };

  const toggleSave = (reel: Reel) => {
    const saved = !reel.saved;
    telemetry(prefs).track("reel_saved", { reel_id: reel.id, event_id: reel.eventId, saved });
    setWants((was) => new Map(was).set(reel.id, saved));
    if (sending.current.has(reel.id)) sending.current.set(reel.id, saved);
    else void send(reel.id, saved);
  };

  const list: ReelsList = feed.data
    ? {
        status: "ready",
        reels: feed.data.pages.flatMap((page) => page.reels.map((r) => (wants.has(r.id) ? { ...r, saved: wants.get(r.id) === true } : r))),
      }
    : pendingRead(feed);
  const heldList = useHeldError(list);

  return (
    <ReelsView
      list={heldList}
      more={feed.isFetchingNextPage ? "loading" : feed.isFetchNextPageError ? "failed" : "idle"}
      onEndReached={() => {
        if (feed.hasNextPage && !feed.isFetchingNextPage && !feed.isFetchNextPageError) void feed.fetchNextPage();
      }}
      onRetry={() => {
        resumeReads();
        void feed.refetch();
      }}
      onRetryMore={() => void feed.fetchNextPage()}
      onToggleSave={toggleSave}
      EventPage={EventPage}
      playing={playing}
    />
  );
}

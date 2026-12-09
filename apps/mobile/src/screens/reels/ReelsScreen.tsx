import { type InfiniteData, useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { Reel, ReelFeedResponse } from "@turnout/contract/app/reels";
import type { ComponentType } from "react";
import { queryKeys } from "@/api/keys";
import { reelsQuery, saveReel } from "@/api/reels";
import { pendingRead } from "@/model/apiError";
import { useApi } from "@/providers/hooks";
import type { ShowPageProps } from "./ReelPage";
import { type ReelsList, ReelsView } from "./ReelsView";

export interface ReelsScreenProps {
  /** The show's page for the swipe to the left, with a way back to the reel. */
  ShowPage: ComponentType<ShowPageProps>;
  /** False while another tab or screen is in front: no reel plays. */
  playing?: boolean;
}

type Feed = InfiniteData<ReelFeedResponse, string | null>;

const withSaved = (feed: Feed | undefined, reelId: string, saved: boolean): Feed | undefined =>
  feed && {
    ...feed,
    pages: feed.pages.map((page) => ({ ...page, reels: page.reels.map((r) => (r.id === reelId ? { ...r, saved } : r)) })),
  };

/** The Reels tab on live data: the feed from GET /reels, and the heart, which saves at once and puts it back if the server refuses. */
export function ReelsScreen({ ShowPage, playing = true }: ReelsScreenProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const feed = useInfiniteQuery(reelsQuery(api));
  const save = useMutation({
    mutationFn: saveReel(api),
    onMutate: ({ reelId, saved }) => {
      queryClient.setQueryData<Feed>(queryKeys.reels(), (old) => withSaved(old, reelId, saved));
    },
    onError: (_error, { reelId, saved }) => {
      queryClient.setQueryData<Feed>(queryKeys.reels(), (old) => withSaved(old, reelId, !saved));
    },
  });

  const list: ReelsList = feed.data ? { status: "ready", reels: feed.data.pages.flatMap((page) => page.reels) } : pendingRead(feed);

  return (
    <ReelsView
      list={list}
      onEndReached={() => {
        if (feed.hasNextPage && !feed.isFetchingNextPage && !feed.isFetchNextPageError) void feed.fetchNextPage();
      }}
      onRetry={() => void feed.refetch()}
      onToggleSave={(reel: Reel) => save.mutate({ reelId: reel.id, saved: !reel.saved })}
      ShowPage={ShowPage}
      playing={playing}
    />
  );
}

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { AppViewSource } from "@turnout/contract/app/stats";
import { useEffect, useEffectEvent } from "react";
import { Share } from "react-native";
import { telemetry } from "@/analytics";
import { isFollowing, useFollow, useFollows } from "@/api/activity";
import { eventsListQuery } from "@/api/events";
import { organiserQuery } from "@/api/hosts";
import { resumeReads } from "@/api/queryClient";
import { host as copy } from "@/copy/host";
import { isApiError, pendingRead } from "@/model/apiError";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { useHeldError } from "@/providers/useHeldError";
import { moments } from "@/ui/moments";
import { openInBrowser } from "@/ui/openInBrowser";
import { type HostDates, type HostState, HostView } from "./HostView";

export interface HostScreenProps {
  hostId: string;
  /** Where the person came from, for the counts. */
  from: AppViewSource;
  onBack: () => void;
  onOpenEvent: (eventId: string) => void;
  onSeeEvents: () => void;
}

/** A host's page on live data: the host, their next dates (the first page of the list filtered to them) and the follow state. */
export function HostScreen({ hostId, from, onBack, onOpenEvent, onSeeEvents }: HostScreenProps) {
  const api = useApi();
  const { prefs, stats } = useDeps();
  const query = useQuery(organiserQuery(api, hostId));
  const list = useInfiniteQuery(eventsListQuery(api, { organiser: hostId }));
  const follows = useFollows();
  const follow = useFollow();
  const following = isFollowing(follows.data, "organiser", hostId);
  // The name comes from the member's own list when the host's page is gone.
  const name = query.data?.name ?? follows.data?.follows.find((entry) => entry.kind === "organiser" && entry.id === hostId)?.name;

  // Counted once per host page, when the host is on screen.
  const viewed = query.data?.id ?? null;
  const countView = useEffectEvent((id: string) => stats.view("host", id, from));
  useEffect(() => {
    if (viewed !== null) countView(viewed);
  }, [viewed]);

  let state: HostState;
  if (query.data) state = { status: "ready", host: query.data };
  else if (isApiError(query.error) && query.error.kind === "not_found")
    state = { status: "not_found", followed: following ? (name ?? null) : null };
  else state = pendingRead(query);
  const heldState = useHeldError(state);

  let dates: HostDates;
  if (list.data) dates = { status: "ready", events: list.data.pages[0]?.events ?? [] };
  else dates = list.isError ? { status: "error" } : { status: "loading" };

  return (
    <HostView
      state={heldState}
      dates={dates}
      following={following}
      onToggleFollow={() => {
        if (name === undefined) return;
        moments.selection();
        follow.mutate(
          {
            follow: { kind: "organiser", id: hostId, name, followedAt: new Date().toISOString() },
            followed: !following,
          },
          { onError: () => moments.error() },
        );
        telemetry(prefs).track("host_followed", { host_id: hostId, followed: !following });
      }}
      onOpenEvent={onOpenEvent}
      onOpenLink={(link, url) => {
        // Instagram shows its visitors no source, so its link goes out as the host wrote it.
        if (!openInBrowser(url, { referral: link === "website" }) || viewed === null) return;
        stats.view(link === "website" ? "host_website" : "host_instagram", viewed, "host");
        telemetry(prefs).track("host_link_opened", { host_id: viewed, link });
      }}
      onShare={() => {
        if (!query.data) return;
        // shortcut: the host link is the public /o/ page, which app links do not cover yet (only /e/*); add an /o/ route to
        // linking.ts, the AASA file and the intent filters when hosts should open in the app.
        void Share.share({ message: copy.shareMessage(query.data.name, query.data.url) })
          .then((result) => {
            if (result.action === Share.sharedAction) telemetry(prefs).track("host_shared", { host_id: hostId });
          })
          .catch(() => undefined);
      }}
      onBack={onBack}
      onRetry={() => {
        resumeReads();
        void query.refetch();
        void list.refetch();
      }}
      onSeeEvents={onSeeEvents}
    />
  );
}

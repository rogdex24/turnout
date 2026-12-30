import { type QueryClient, queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import {
  type EventChange,
  type Follow,
  type FollowKind,
  type FollowsResponse,
  followsResponseSchema,
  type SavedEvent,
  type SavedEventsResponse,
  savedEventsResponseSchema,
} from "@turnout/contract/app/activity";
import type { ApiEvent } from "@turnout/contract/events";
import { z } from "zod";
import { useDeps } from "@/providers/AppProviders";
import { useSessionState } from "@/providers/hooks";
import type { ApiClient } from "./client";
import { queryKeys } from "./keys";
import { changeCached } from "./queryClient";

/**
 * The member's own activity: saved events, followed hosts and the booking-link count. Save and follow change the cached list first and
 * put it back when the server says no, so the button answers at once. Every call needs a signed-in member.
 */

export const savesQuery = (api: ApiClient) =>
  queryOptions({ queryKey: queryKeys.saves(), queryFn: () => api.request({ path: "/saves", schema: savedEventsResponseSchema }) });

export const followsQuery = (api: ApiClient) =>
  queryOptions({ queryKey: queryKeys.follows(), queryFn: () => api.request({ path: "/follows", schema: followsResponseSchema }) });

/** PUT or DELETE /events/:id/save. 204 the first time and on a repeat. */
export function putSave(api: ApiClient, eventId: string, saved: boolean): Promise<void> {
  return api.request({
    method: saved ? "PUT" : "DELETE",
    path: `/events/${encodeURIComponent(eventId)}/save`,
    body: {},
    schema: z.void(),
  });
}

/** PUT or DELETE /organisers/:id/follow (or /series/:id/follow). 204 the first time and on a repeat. */
export function putFollow(api: ApiClient, kind: FollowKind, id: string, followed: boolean): Promise<void> {
  return api.request({
    method: followed ? "PUT" : "DELETE",
    path: `/${kind === "organiser" ? "organisers" : "series"}/${encodeURIComponent(id)}/follow`,
    body: {},
    schema: z.void(),
  });
}

/** POST /events/:id/click: the app opened the booking link. Best effort; the caller never waits on it. */
export function recordClick(api: ApiClient, eventId: string): void {
  void api
    .request({ method: "POST", path: `/events/${encodeURIComponent(eventId)}/click`, body: {}, schema: z.void() })
    .catch(() => undefined);
}

/** The saved row the list shows for an event, before the server has answered. */
export function savedFromEvent(event: ApiEvent, savedAt: string): SavedEvent {
  return {
    eventId: event.id,
    title: event.title,
    startsAt: event.starts_at_local,
    isAllDay: event.is_all_day,
    savedAt,
    area: event.venue.area,
    category: event.category,
    venueName: event.venue.name,
  };
}

export type SaveChange = { event: SavedEvent; saved: boolean };
export type FollowChange = { follow: Follow; followed: boolean };

/** The saves list with one event added (soonest first, as the server orders it) or taken out. */
export function withSave(list: SavedEventsResponse | undefined, { event, saved }: SaveChange): SavedEventsResponse | undefined {
  if (list === undefined) return list;
  const rest = list.saves.filter((entry) => entry.eventId !== event.eventId);
  if (!saved) return { ...list, saves: rest, ...(list.gone && { gone: list.gone.filter((entry) => entry.eventId !== event.eventId) }) };
  const at = Date.parse(event.startsAt);
  const index = rest.findIndex((entry) => Date.parse(entry.startsAt) > at);
  return { ...list, saves: index === -1 ? [...rest, event] : [...rest.slice(0, index), event, ...rest.slice(index)] };
}

/** The follows list with one follow added (newest first) or taken out. */
export function withFollow(list: FollowsResponse | undefined, { follow, followed }: FollowChange): FollowsResponse | undefined {
  if (list === undefined) return list;
  const rest = list.follows.filter((entry) => !(entry.kind === follow.kind && entry.id === follow.id));
  return { follows: followed ? [follow, ...rest] : rest };
}

/** Mutation options for save and unsave, with the optimistic change and its undo. */
export function saveMutation(api: ApiClient, queryClient: QueryClient) {
  const key = queryKeys.saves();
  return {
    mutationFn: (change: SaveChange) => putSave(api, change.event.eventId, change.saved),
    onMutate: async (change: SaveChange) => ({
      undo: await changeCached<SavedEventsResponse>(queryClient, key, (list) => withSave(list, change)),
    }),
    onError: (_error: unknown, _change: SaveChange, context: { undo: () => void } | undefined) => context?.undo(),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  };
}

/** Mutation options for follow and unfollow, with the optimistic change and its undo. */
export function followMutation(api: ApiClient, queryClient: QueryClient) {
  const key = queryKeys.follows();
  return {
    mutationFn: ({ follow, followed }: FollowChange) => putFollow(api, follow.kind, follow.id, followed),
    onMutate: async (change: FollowChange) => ({
      undo: await changeCached<FollowsResponse>(queryClient, key, (list) => withFollow(list, change)),
    }),
    onError: (_error: unknown, _change: FollowChange, context: { undo: () => void } | undefined) => context?.undo(),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  };
}

/** The saves list, read only while signed in. */
export function useSaves() {
  const { api } = useDeps();
  const { status } = useSessionState();
  return useQuery({ ...savesQuery(api), enabled: status === "signed_in" });
}

/** The follows list, read only while signed in. */
export function useFollows() {
  const { api } = useDeps();
  const { status } = useSessionState();
  return useQuery({ ...followsQuery(api), enabled: status === "signed_in" });
}

/** Save or unsave: `mutate({ event: savedFromEvent(event, now), saved })`. */
export function useSaveEvent() {
  const { api, queryClient } = useDeps();
  return useMutation(saveMutation(api, queryClient));
}

/** Follow or unfollow: `mutate({ follow: { kind, id, followedAt }, followed })`. */
export function useFollow() {
  const { api, queryClient } = useDeps();
  return useMutation(followMutation(api, queryClient));
}

/** Whether the event is in the cached saves list. */
export function isSaved(list: SavedEventsResponse | undefined, eventId: string): boolean {
  return list?.saves.some((entry) => entry.eventId === eventId) ?? false;
}

/** What moved for this event since the member heard of it, from the cached saves answer. */
export function changeOf(list: SavedEventsResponse | undefined, eventId: string): EventChange | null {
  return list?.changes?.find((entry) => entry.eventId === eventId) ?? null;
}

/** Whether the target is in the cached follows list. */
export function isFollowing(list: FollowsResponse | undefined, kind: FollowKind, id: string): boolean {
  return list?.follows.some((entry) => entry.kind === kind && entry.id === id) ?? false;
}

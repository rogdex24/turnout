import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { type PassportResponse, type PassportStamp, passportResponseSchema } from "@turnout/contract/app/reviews";
import { z } from "zod";
import type { ApiClient } from "./client";
import { queryKeys } from "./keys";

/** GET /me/passport: every evening the signed-in member said they went to, newest first. Never written to disk. */
export const passportQuery = (api: ApiClient) =>
  queryOptions({
    queryKey: queryKeys.passport(),
    queryFn: async (): Promise<PassportStamp[]> => (await api.request({ path: "/me/passport", schema: passportResponseSchema })).stamps,
  });

/** Mutation options for Remove. 403 while the member's review of that event is hidden or removed. */
export const removeStampMutation = (api: ApiClient, queryClient: QueryClient) => ({
  mutationFn: (eventId: string): Promise<void> =>
    api.request({ method: "DELETE", path: `/events/${encodeURIComponent(eventId)}/attendance`, body: {}, schema: z.void() }),
  onSuccess: async (_answer: unknown, eventId: string) => {
    const queryKey = queryKeys.passport();
    // A read that began before the removal would bring the stamp back.
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<PassportResponse["stamps"]>(queryKey, (stamps) => stamps?.filter((stamp) => stamp.eventId !== eventId));
    void queryClient.invalidateQueries({ queryKey });
    void queryClient.invalidateQueries({ queryKey: queryKeys.reviews(eventId) });
    // A host's rating may have had this member's review in it.
    void queryClient.invalidateQueries({ queryKey: queryKeys.organisers() });
  },
});

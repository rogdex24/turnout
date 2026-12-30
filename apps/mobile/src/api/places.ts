import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { type Place, type PlaceDetail, placeDetailSchema, placesSchema } from "@turnout/contract/places";
import { apiBaseUrl } from "./baseUrl";
import { type ApiClient, buildUrl } from "./client";
import { queryKeys } from "./keys";

/** The server names a photo by its path, and the image view needs the whole address. */
const withPhotoAddress = <T extends Place>(place: T): T => ({
  ...place,
  photo: { ...place.photo, url: buildUrl(apiBaseUrl(), "origin", place.photo.url) },
});

/** GET /api/places, public. Nothing on Home waits for it. */
export const placesQuery = (api: ApiClient) =>
  queryOptions({
    queryKey: queryKeys.places(),
    queryFn: async (): Promise<Place[]> =>
      (await api.request({ root: "origin", path: "/api/places", schema: placesSchema, auth: false })).places.map(withPhotoAddress),
  });

/** GET /api/places/:slug. */
export const placeQuery = (api: ApiClient, slug: string) =>
  queryOptions({
    queryKey: queryKeys.place(slug),
    queryFn: async (): Promise<PlaceDetail> =>
      withPhotoAddress(
        await api.request({ root: "origin", path: `/api/places/${encodeURIComponent(slug)}`, schema: placeDetailSchema, auth: false }),
      ),
  });

/** What the list says of a place: the top of its page while the rest is read, and offline. */
export const placeCopy = (queryClient: QueryClient, slug: string): Place | undefined =>
  queryClient.getQueryData<Place[]>(queryKeys.places())?.find((place) => place.slug === slug);

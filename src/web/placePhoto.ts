import { PLACE_PHOTO_PREFIX } from "../catalog/cityPlace.js";
import type { ObjectStore } from "../utils/objectStore.js";

/** Where the site serves the pictures of places. Not under `/places/`, whose links open the app. */
export const PLACE_PHOTO_PATH = "/place-photos/";

/** One plain file name: no slash, no dot but the last, no percent sign, so it can name nothing outside the places part of the store. */
const FILE = /^[a-z0-9][a-z0-9-]{0,180}\.jpg$/;

/** The address of a stored photo, from the root of the site. The key is made from the picture's bytes, so one address is one picture. */
export const placePhotoPath = (key: string): string => PLACE_PHOTO_PATH + key.slice(PLACE_PHOTO_PREFIX.length);

/** GET /place-photos/<file>: a photo of a place, for everyone and for good. It can reach no other object, such as a member's photo. */
export async function placePhotoResponse(store: ObjectStore, request: Request): Promise<Response> {
  const none = (status: number) => new Response(null, { status, headers: { "cache-control": "no-store" } });
  if (request.method !== "GET" && request.method !== "HEAD") return none(405);
  const file = new URL(request.url).pathname.slice(PLACE_PHOTO_PATH.length);
  if (!FILE.test(file)) return none(404);
  const photo = await store.get(PLACE_PHOTO_PREFIX + file);
  if (photo === null) return none(404);
  return new Response(photo.bytes as Uint8Array<ArrayBuffer>, {
    headers: {
      "content-type": "image/jpeg",
      "cache-control": "public, max-age=31536000, immutable",
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
    },
  });
}

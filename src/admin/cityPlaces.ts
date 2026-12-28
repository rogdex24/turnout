/** The Places page: check, publish and recheck places. The rows are catalog's (`catalog/cityPlace.ts`), and every write leaves an `operator_action` row. */
import type { Database } from "bun:sqlite";
import { PLACE_CHECK_DAYS, PLACE_KINDS, PLACE_NAME_MAX, PLACE_POINT_SOURCES, PLACE_TEXT_MAX } from "@turnout/contract/places";
import { z } from "zod";
import { AREAS } from "../catalog/area.js";
import { allPlaces, deletePlace, markPlaceEdited, type PlaceRow, placeById, savePlace, setPlaceState } from "../catalog/cityPlace.js";
import { isUsablePoint } from "../catalog/venue.js";
import { recordAction } from "../social/operator.js";
import { addDaysToDate, DAY_MS, istCalendarDate } from "../utils/time.js";
import { HttpError, parseBody } from "./api.js";
import type { AdminFiles } from "./files.js";

/** What it still needs before it can be published. The table's CHECK asks the same. */
function missing(place: PlaceRow): string[] {
  const needs = {
    "the line": place.line,
    "what one can do alone": place.alone,
    "the day it was checked": place.checkedAt,
    "a photo": place.photo,
  };
  return Object.entries(needs).flatMap(([name, value]) => (value === null ? [name] : []));
}

export function listPlaces(db: Database, now: Date) {
  const today = istCalendarDate(now);
  return {
    areas: AREAS,
    places: allPlaces(db).map((place) => {
      const daysSinceChecked = place.checkedAt === null ? null : Math.round((Date.parse(today) - Date.parse(place.checkedAt)) / DAY_MS);
      return {
        ...place,
        missing: missing(place),
        daysSinceChecked,
        checkAgain: daysSinceChecked !== null && daysSinceChecked > PLACE_CHECK_DAYS,
      };
    }),
  };
}

const text = z
  .string()
  .trim()
  .max(PLACE_TEXT_MAX)
  .transform((value) => value || null);

const saveBody = z
  .strictObject({
    name: z.string().trim().min(1).max(PLACE_NAME_MAX),
    kind: z.enum(PLACE_KINDS),
    area: z.enum(AREAS),
    lat: z.number(),
    lng: z.number(),
    pointSource: z.enum(PLACE_POINT_SOURCES),
    line: text,
    alone: text,
    headsUp: text,
    officialUrl: z
      .string()
      .trim()
      .max(500)
      .refine(
        (value) => value === "" || (URL.canParse(value) && new URL(value).protocol === "https:"),
        "an official page starts with https://",
      )
      .transform((value) => value || null),
    checkedAt: z
      .string()
      .refine((value) => value === "" || (/^\d{4}-\d{2}-\d{2}$/.test(value) && addDaysToDate(value, 0) === value), "a day is YYYY-MM-DD")
      .transform((value) => value || null),
  })
  .refine(({ lat, lng }) => isUsablePoint(lat, lng), { path: ["lat"], message: "that point is not a place in Hyderabad" });

function needPlace(db: Database, id: string): PlaceRow {
  const place = placeById(db, id);
  if (place === null) throw new HttpError(404, "no such place");
  return place;
}

const trail = (db: Database, action: string, subjectId: string, now: Date) =>
  recordAction(db, { action, subjectKind: "place", subjectId, now });

export function savePlaceAction(db: Database, id: string, body: unknown, now: Date) {
  const { checkedAt, ...facts } = parseBody(saveBody, body);
  if (checkedAt !== null && checkedAt > istCalendarDate(now)) throw new HttpError(400, "the day it was checked is still to come");
  return db
    .transaction(() => {
      const place = needPlace(db, id);
      const lacks = missing({ ...place, ...facts, checkedAt });
      if (place.state === "published" && lacks.length > 0) {
        throw new HttpError(409, `a published place keeps ${lacks.join(", ")}; unpublish it first`);
      }
      savePlace(db, id, facts, now.toISOString());
      markPlaceEdited(db, id, checkedAt, now.toISOString());
      trail(db, "place_save", id, now);
      return { id };
    })
    .immediate();
}

export function publishPlaceAction(db: Database, id: string, now: Date) {
  return db
    .transaction(() => {
      const place = needPlace(db, id);
      if (place.state === "published") return { id };
      const lacks = missing(place);
      if (lacks.length > 0) throw new HttpError(409, `it still needs ${lacks.join(", ")}`);
      setPlaceState(db, id, "published", now.toISOString());
      trail(db, "place_publish", id, now);
      return { id };
    })
    .immediate();
}

export function unpublishPlaceAction(db: Database, id: string, now: Date) {
  return db
    .transaction(() => {
      if (needPlace(db, id).state === "draft") return { id };
      setPlaceState(db, id, "draft", now.toISOString());
      trail(db, "place_unpublish", id, now);
      return { id };
    })
    .immediate();
}

/** Deletes a draft and its photo. The place comes back with the next import while it is in the file. */
export async function deletePlaceAction(db: Database, files: AdminFiles | null, id: string, now: Date): Promise<void> {
  const photo = db
    .transaction(() => {
      const place = needPlace(db, id);
      if (place.state !== "draft") throw new HttpError(409, "unpublish it first: people may have its link");
      deletePlace(db, id);
      trail(db, "place_delete", id, now);
      return place.photo;
    })
    .immediate();
  if (photo !== null) await files?.store.delete(photo.key);
}

/** The photo of a place in any state, for the preview. The key comes from the row, never from the request. */
export async function placePhoto(db: Database, files: AdminFiles | null, id: string): Promise<Response> {
  const { photo } = needPlace(db, id);
  const stored = photo && files ? await files.store.get(photo.key) : null;
  if (stored === null) throw new HttpError(404, "no photo here");
  return new Response(stored.bytes as Uint8Array<ArrayBuffer>, { headers: { "content-type": "image/jpeg", "cache-control": "no-store" } });
}

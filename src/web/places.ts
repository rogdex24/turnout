import type { Database } from "bun:sqlite";
import { mixPlaces, PLACE_NEARBY, type Place } from "@turnout/contract/places";
import { type PublishedPlace, publishedPlaces } from "../catalog/cityPlace.js";
import { placePhotoPath } from "./placePhoto.js";
import { collapseRuns, emptyFilters, queryListingEvents } from "./queries.js";
import type { EventCard, NowFn } from "./types.js";

/** What the list says of a place. The photo's address is from the root of the server, so it is right behind any proxy. */
export function toApiPlace(place: PublishedPlace, origin: string): Place {
  const { slug, name, kind, area, lat, lng, line, photo } = place;
  return {
    slug,
    url: `${origin}/places/${slug}`,
    name,
    kind,
    area,
    lat,
    lng,
    line,
    photo: {
      url: placePhotoPath(photo.key),
      width: photo.width,
      height: photo.height,
      author: photo.author,
      licence: photo.licence,
      licence_url: photo.licenceUrl,
      source_url: photo.sourceUrl,
    },
  };
}

/** The published places in the order both the app and the site show them. */
export const orderedPlaces = (db: Database): PublishedPlace[] => mixPlaces(publishedPlaces(db));

/** Room for the later dates of one event, which count as one. */
const NEARBY_ROWS = 60;

/** What is on near a place in the coming days, soonest first, each event once. Only venues with an exact point can be near. */
export function eventsNear(db: Database, { lat, lng }: Pick<PublishedPlace, "lat" | "lng">, now: NowFn): EventCard[] {
  const filters = { ...emptyFilters(), lat, lng, radiusKm: PLACE_NEARBY.km, sortByTime: true };
  return collapseRuns(queryListingEvents(db, filters, now, NEARBY_ROWS, PLACE_NEARBY.days), now())
    .slice(0, PLACE_NEARBY.max)
    .map(({ row }) => row);
}

import { PLACE_KIND_LABELS, type Place } from "@turnout/contract/places";
import { haversineMetres, type Point } from "./distance";
import { areaLabel } from "./eventList";

/** "Museum, Banjara Hills" */
export const placeKindLine = ({ kind, area }: Pick<Place, "kind" | "area">): string =>
  [PLACE_KIND_LABELS[kind], areaLabel(area)].filter(Boolean).join(", ");

/** The slugs in the order to show them: the nearest first from where the person is, or the server's own order when we do not know that. */
export function placeOrder(places: readonly Place[], near: Point | null): string[] {
  const sorted = near === null ? places : [...places].sort((a, b) => haversineMetres(near, a) - haversineMetres(near, b));
  return sorted.map(({ slug }) => slug);
}

/** The places in an order that was set before. One that is new since then goes last, so nothing moves. */
export function inOrder(places: readonly Place[], order: readonly string[]): Place[] {
  const at = (place: Place) => (order.includes(place.slug) ? order.indexOf(place.slug) : order.length);
  return [...places].sort((a, b) => at(a) - at(b));
}

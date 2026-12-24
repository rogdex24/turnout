/** A point on the map, in degrees. */
export interface Point {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_M = 6_371_000;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** The straight distance over the ground between two points, in metres. */
export function haversineMetres(a: Point, b: Point): number {
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * How far a venue is, as a card shows it: "2.1 km". Null when Near me is off or the server gave no exact point. Never under 0.1,
 * because the person's own point is rounded to about 100 metres.
 */
export function kmTo(from: Point | null, venue: { lat: number | null; lng: number | null }): string | null {
  if (from === null || venue.lat === null || venue.lng === null) return null;
  return `${Math.max(0.1, haversineMetres(from, { lat: venue.lat, lng: venue.lng }) / 1000).toFixed(1)} km`;
}

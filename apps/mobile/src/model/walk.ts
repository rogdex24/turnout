// Parked: go-together
// Not wired to any route; "Parked: go-together" in AGENTS.md says how it comes back.
import { haversineMetres, type Point } from "./distance";

/** Streets are not straight lines, so the straight distance is stretched by this much. */
const ROUTE_FACTOR = 1.3;
const WALK_KM_PER_HOUR = 4.8;
/** Within this many metres of the cafe the person is at the cafe. */
export const AT_CAFE_METRES = 75;

export type WalkState = { kind: "at_cafe" } | { kind: "walk"; minutes: number; metres: number };

/** Where the person stands against the cafe: at it, or a walk of whole minutes (never less than one) away. */
export function walkTo(from: Point, cafe: Point): WalkState {
  const straight = haversineMetres(from, cafe);
  if (straight <= AT_CAFE_METRES) return { kind: "at_cafe" };
  const metres = straight * ROUTE_FACTOR;
  const minutes = Math.max(1, Math.round(metres / ((WALK_KM_PER_HOUR * 1000) / 60)));
  return { kind: "walk", minutes, metres: Math.round(metres) };
}

/** A point only counts when both numbers are real. The server sends null for a cafe it has not placed. */
export function toPoint(lat: number | null | undefined, lng: number | null | undefined): Point | null {
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

import { z } from "zod";

/** About 110 m: enough for "near me" and for an area, not enough for a front door. The phone rounds before it sends. */
export const LOCATION_DECIMALS = 3;

export function roundCoordinate(degrees: number): number {
  return Number(degrees.toFixed(LOCATION_DECIMALS));
}

/** PUT /me/location: where the phone is now. The server keeps only the latest one. DELETE /me/location forgets it and answers 204. */
export const locationRequestSchema = z
  .object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    /** The phone's own estimate in metres, null when it gives none. A person can allow only an approximate location. */
    accuracyM: z.number().min(0).max(1_000_000).nullable(),
  })
  .strict();
export type LocationRequest = z.infer<typeof locationRequestSchema>;

/** DELETE /me/location takes an empty body (or `{}`), and neither call takes a query. */
export const locationEmptySchema = z.object({}).strict();

/** `other` is Hyderabad but near no area we name, `outside` is not Hyderabad. */
export const locationResponseSchema = z.object({ area: z.string() });
export type LocationResponse = z.infer<typeof locationResponseSchema>;

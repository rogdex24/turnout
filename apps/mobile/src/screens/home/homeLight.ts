import type { HomeFilters } from "@/model/homeFilters";
import { seedOf } from "@/ui/PosterArt";

/** Where the light stands along the top, 0.1 to 0.9. Each choice of filters has its own place, so the light moves on every change. */
export function homeLightX({ near, ...choice }: HomeFilters): number {
  return 0.1 + ((seedOf(JSON.stringify([choice, near !== null])) % 9) / 8) * 0.8;
}

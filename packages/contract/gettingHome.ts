import { haversineMetres, type Point } from "./geo.js";
import { LAST_TRAIN, METRO_CHECK_DAYS, METRO_STATIONS, type MetroStation } from "./metro.js";

/** Getting home from an evening event: what the app and the site say, word for word the same. Zod-free. */

/** Further than this in a straight line, no station counts as near. */
const NEAR_METRES = 2_000;
/** An evening starts at 5 pm. An event that starts earlier counts when it ends at 9 pm or later. */
const EVENING_FROM = 17;
const LATE_END_FROM = 21;
/** The night belongs to the day it began on until 4 am. */
const NIGHT_OVER = 4;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const IST_OFFSET_MS = 5.5 * HOUR_MS;

/** Which evening a moment belongs to, and its hour on that evening: 4 to 28, so half past midnight is 24.5. */
function evening(at: number): { day: number; hour: number } {
  const local = at + IST_OFFSET_MS - NIGHT_OVER * HOUR_MS;
  const day = Math.floor(local / DAY_MS);
  return { day, hour: (local - day * DAY_MS) / HOUR_MS + NIGHT_OVER };
}

/** "11 pm", "10:30 pm". */
function clock(hour: number): string {
  const minutes = Math.round(hour * 60) % (24 * 60);
  const h = Math.floor(minutes / 60);
  const past = minutes % 60;
  return `${h % 12 || 12}${past ? `:${String(past).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}

/** "600 m", "1.4 km". To the nearest 100 m, and never none. */
function distance(metres: number): string {
  const hundreds = Math.max(1, Math.round(metres / 100));
  return hundreds < 10 ? `${hundreds * 100} m` : `${hundreds / 10} km`;
}

function nearest(point: Point): { station: MetroStation; metres: number } | null {
  let best: { station: MetroStation; metres: number } | null = null;
  for (const station of METRO_STATIONS) {
    const metres = haversineMetres(point, station);
    if (metres <= NEAR_METRES && (best === null || metres < best.metres)) best = { station, metres };
  }
  return best;
}

export interface GettingHomeInput {
  /** The venue's exact point. Null when it has none, or only the middle of its area. */
  point: Point | null;
  /** ISO instants. `startsAt` is null when only the day is known. */
  startsAt: string | null;
  endsAt: string | null;
  now: number;
}

export interface GettingHome {
  /** The station near the venue. `end`: a line ends here. */
  station: { title: string; distance: string; end: boolean } | null;
  /** The rest, a sentence or two each: about the trains, about when the event ends, or that a ride is needed. */
  lines: { about: "train" | "end" | "ride"; text: string }[];
}

export const GETTING_HOME_TITLE = "Getting home";
export const METRO_TIMINGS_LINK = "Metro timings";

/** What to say about getting home, or null when there is nothing to say: a day event, one that has begun, or no time given. */
export function gettingHome({ point, startsAt, endsAt, now }: GettingHomeInput): GettingHome | null {
  const starts = Date.parse(startsAt ?? "");
  // Also false for a time that does not parse.
  if (!(now < starts)) return null;
  const start = evening(starts);
  const given = Date.parse(endsAt ?? "");
  // An end at or before the start is a mistake in the listing.
  const end = given > starts ? evening(given) : null;
  if (start.hour < EVENING_FROM && (end === null || end.hour < LATE_END_FROM)) return null;

  const near = point && nearest(point);
  const known = now - Date.parse(LAST_TRAIN.checkedOn) <= METRO_CHECK_DAYS * DAY_MS;
  if (point === null && !known) return null;

  const station = near && {
    title: `${near.station.name} metro, ${near.station.lines.join(" and ")} ${near.station.lines.length > 1 ? "Lines" : "Line"}`,
    distance: `About ${distance(near.metres)} away in a straight line`,
    end: near.station.end,
  };
  // Without a time we stand behind, only where the station is.
  if (station && !known) return { station, lines: [] };

  const lines: GettingHome["lines"] = [];
  const last = clock(LAST_TRAIN.hour);
  if (near) {
    const here = near.station.end ? `${near.station.name} is one of them` : `they reach ${near.station.name} after that`;
    lines.push({ about: "train", text: `The last trains leave the end stations at ${last}, and ${here}. Times can change.` });
  } else if (point) {
    lines.push({ about: "ride", text: "There is no metro station near the venue, so plan a ride home." });
  } else {
    lines.push({
      about: "train",
      text: `The listing has no exact place on the map, so we can't name the nearest metro. The last trains leave the end stations at ${last}. Times can change.`,
    });
  }

  const sameNight = end?.day === start.day;
  const ending =
    end === null
      ? "End time not listed."
      : sameNight
        ? `The listing says this ends at ${clock(end.hour)}.`
        : "This goes on into another day.";
  // At a station in the middle of a line the last train passes some time after it left the end, so the words leave room for that.
  const stopped = "Count on the metro having stopped by then, and plan a ride home.";
  const metro = near !== null || point === null;
  if (metro && start.hour >= LAST_TRAIN.hour) lines.push({ about: "ride", text: `This starts at ${clock(start.hour)}. ${stopped}` });
  else if (metro && end && sameNight && end.hour >= LAST_TRAIN.hour) lines.push({ about: "ride", text: `${ending} ${stopped}` });
  else lines.push({ about: "end", text: ending });
  return { station, lines };
}

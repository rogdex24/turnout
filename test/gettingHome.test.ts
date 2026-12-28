import { describe, expect, test } from "bun:test";
import { haversineMetres } from "@turnout/contract/geo";
import { gettingHome } from "@turnout/contract/gettingHome";
import { METRO_LINES, METRO_STATIONS, stationsOf } from "@turnout/contract/metro";
import { siteResponse } from "../src/web/index.js";
import { seedShow } from "./helpers/socialFixture.js";
import { memoryDb } from "./helpers.js";

const station = (name: string) => {
  const found = METRO_STATIONS.find((s) => s.name === name);
  if (!found) throw new Error(name);
  return found;
};

describe("the station list", () => {
  test("has the 56 open stations, with the three that lines share counted once", () => {
    expect(METRO_LINES.map((line) => [line, stationsOf(line).length])).toEqual([
      ["Red", 27],
      ["Blue", 23],
      ["Green", 9],
    ]);
    expect(METRO_STATIONS).toHaveLength(56);
    expect(METRO_STATIONS.filter((s) => s.lines.length > 1).map((s) => [s.name, s.lines])).toEqual([
      ["Ameerpet", ["Red", "Blue"]],
      ["MG Bus Station", ["Red", "Green"]],
      ["Parade Ground", ["Blue", "Green"]],
    ]);
    expect(METRO_STATIONS.filter((s) => s.end).map((s) => s.name)).toEqual(["Miyapur", "LB Nagar", "Nagole", "Raidurg"]);
  });

  test.each(METRO_LINES)("the stops of the %s Line follow each other 400 m to 2 km apart, so a wrong point shows", (line) => {
    const stops = stationsOf(line).map(station);
    for (const [at, stop] of stops.slice(1).entries()) {
      // `entries` of the list without its first, so `at` is the stop before.
      const metres = haversineMetres(stops[at]!, stop);
      expect({ from: stops[at]!.name, to: stop.name, ok: metres > 400 && metres < 2_000, metres }).toMatchObject({ ok: true });
    }
  });
});

const NOW = Date.parse("2026-12-28T12:00:00+05:30");
const ist = (time: string, day = "2027-01-02") => `${day}T${time}:00+05:30`;
const RAIDURG = station("Raidurg");
/** About 1.1 km north of Madhapur, which is in the middle of the Blue Line. */
const BY_MADHAPUR = { lat: 17.4472, lng: 78.4005 };
const FAR = { lat: 17.25, lng: 78.3 };
const say = (startsAt: string | null, endsAt: string | null = null, over: Partial<Parameters<typeof gettingHome>[0]> = {}) =>
  gettingHome({ point: BY_MADHAPUR, startsAt, endsAt, now: NOW, ...over });
const texts = (home: ReturnType<typeof gettingHome>) => home?.lines.map((line) => line.text);

describe("when it speaks", () => {
  test("for an evening event to come, by its start or its end", () => {
    expect(say(ist("16:59"))).toBeNull();
    expect(say(ist("17:00"))).not.toBeNull();
    expect(say(ist("14:00"), ist("20:59"))).toBeNull();
    expect(say(ist("14:00"), ist("21:00"))).not.toBeNull();
    expect(say(ist("14:00"), ist("00:30", "2027-01-03"))).not.toBeNull();
    expect(say(ist("16:00"), ist("05:00", "2027-01-03"))).not.toBeNull();
    expect(say(ist("15:00"), ist("04:00", "2027-01-03"))).not.toBeNull();
  });

  test("a start in the small hours counts only when it ends that night", () => {
    expect(say(ist("00:30"), ist("03:00"))).not.toBeNull();
    expect(say(ist("00:30"))).toBeNull();
    expect(say(ist("03:00"), ist("11:00"))).toBeNull();
    expect(say(ist("03:00"), ist("21:30"))).toBeNull();
    expect(say(ist("05:00"), ist("07:00"))).toBeNull();
  });

  test("a start at midnight sharp is a listing with no time", () => {
    expect(say(ist("00:00"))).toBeNull();
    expect(say(ist("00:00"), ist("21:00", "2027-01-04"))).toBeNull();
    expect(say(ist("00:00"), ist("03:00"))).toBeNull();
  });

  test("not once it has begun, and not with only a day or a time that is no time", () => {
    expect(say(ist("19:00"), null, { now: Date.parse(ist("19:00")) })).toBeNull();
    expect(say(null)).toBeNull();
    expect(say("soon")).toBeNull();
  });

  test("a fair or summit of several days that opens by day says nothing, however late its last day closes", () => {
    expect(say(ist("09:00"), ist("18:00", "2027-01-03"))).toBeNull();
    expect(say(ist("11:00"), ist("21:00", "2027-01-04"))).toBeNull();
    expect(say(ist("10:00"), ist("23:30", "2027-01-03"))).toBeNull();
  });
});

describe("near a station", () => {
  test("names it with the distance, and says the last trains pass a stop on the way after they left the end", () => {
    const home = say(ist("19:00"), ist("22:30"));
    expect(home?.station).toEqual({ title: "Madhapur metro, Blue Line", distance: "About 1.1 km away in a straight line", end: false });
    expect(texts(home)).toEqual([
      "The last trains leave the end stations at 11:00 PM, and they reach Madhapur after that. Times can change.",
      "The listing says this ends at 10:30 PM.",
    ]);
  });

  test("at an end station the last train leaves at that time", () => {
    const home = say(ist("19:00"), null, { point: RAIDURG });
    expect(home?.station).toEqual({ title: "Raidurg metro, Blue Line", distance: "About 100 m away in a straight line", end: true });
    expect(texts(home)).toEqual([
      "The last trains leave the end stations at 11:00 PM, and Raidurg is one of them. Times can change.",
      "End time not listed.",
    ]);
    expect(say(ist("19:00"), null, { point: station("Ameerpet") })?.station?.title).toBe("Ameerpet metro, Red and Blue Lines");
  });

  test("where one line ends and another runs through, the last trains are there at or after that time", () => {
    for (const name of ["MG Bus Station", "Parade Ground"]) {
      const home = say(ist("19:00"), null, { point: station(name) });
      expect(home?.station?.end).toBe(false);
      expect(texts(home)?.at(0)).toContain(`they reach ${name} at or after that.`);
    }
  });

  test("an end after the last trains, before or after midnight, needs a ride", () => {
    const stopped = "Count on the metro having stopped by then, and plan a ride home.";
    expect(say(ist("19:00"), ist("22:59"))?.lines.at(-1)?.about).toBe("end");
    expect(say(ist("19:00"), ist("23:00"))?.lines.at(-1)).toEqual({
      about: "ride",
      text: `The listing says this ends at 11:00 PM. ${stopped}`,
    });
    expect(texts(say(ist("19:00"), ist("00:30", "2027-01-03")))?.at(-1)).toBe(`The listing says this ends at 12:30 AM. ${stopped}`);
    expect(texts(say(ist("23:30")))?.at(-1)).toBe(`This starts at 11:30 PM. ${stopped}`);
    expect(texts(say(ist("00:30"), ist("03:00")))?.at(-1)).toBe(`This starts at 12:30 AM. ${stopped}`);
    for (const [starts, ends, said] of [
      ["21:00", "04:00", "4:00 AM"],
      ["21:00", "05:00", "5:00 AM"],
      ["15:00", "04:00", "4:00 AM"],
      ["16:00", "05:59", "5:59 AM"],
    ] as const) {
      expect(texts(say(ist(starts), ist(ends, "2027-01-03")))?.at(-1)).toBe(`The listing says this ends at ${said}. ${stopped}`);
    }
  });

  test("an end on another day, or before the start, is not read as tonight's", () => {
    expect(texts(say(ist("20:00"), ist("06:00", "2027-01-03")))?.at(-1)).toBe("This goes on into another day.");
    expect(texts(say(ist("20:00"), ist("20:00")))?.at(-1)).toBe("End time not listed.");
  });
});

describe("no station to name", () => {
  test("beyond 2 km it says so, and the end time without a word on trains", () => {
    const home = say(ist("19:00"), ist("23:30"), { point: FAR });
    expect(home?.station).toBeNull();
    expect(texts(home)).toEqual([
      "There is no metro station near the venue, so plan a ride home.",
      "The listing says this ends at 11:30 PM.",
    ]);
  });

  test("the edge is 2 km in a straight line", () => {
    const south = (metres: number) => ({ lat: RAIDURG.lat - metres / 111_195, lng: RAIDURG.lng });
    expect(say(ist("19:00"), null, { point: south(1_990) })?.station?.distance).toBe("About 2 km away in a straight line");
    expect(say(ist("19:00"), null, { point: south(2_010) })?.station).toBeNull();
  });

  test("a venue with no exact point gets no distance and no station", () => {
    const home = say(ist("19:00"), null, { point: null });
    expect(home?.station).toBeNull();
    expect(texts(home)?.join(" ")).not.toMatch(/away|\d km|\d m\b/);
    expect(texts(home)?.at(0)).toContain("We don't have this venue's exact place on the map, so check how far it is");
  });
});

describe("90 days after the timings were checked", () => {
  const now = (day: string) => ({ now: Date.parse(`${day}T06:00:00+05:30`) });
  const later = [ist("19:00", "2027-05-01"), ist("23:30", "2027-05-01")] as const;
  test("the time goes and the station stays", () => {
    expect(say(...later, now("2027-03-27"))?.lines).toHaveLength(2);
    const old = say(...later, now("2027-03-29"));
    expect(old?.station?.title).toBe("Madhapur metro, Blue Line");
    expect(old?.lines).toEqual([]);
  });
  test("far from a station the ride stays, and with no point nothing does", () => {
    expect(texts(say(...later, { ...now("2027-03-29"), point: FAR }))?.at(0)).toContain("plan a ride home");
    expect(say(...later, { ...now("2027-03-29"), point: null })).toBeNull();
  });
});

describe("the event page on the site", () => {
  const page = async (show: Partial<Parameters<typeof seedShow>[1]>, venue: string) => {
    const db = memoryDb();
    seedShow(db, { id: "gig", startsAt: ist("19:00"), ...show });
    db.run(`UPDATE venue SET ${venue}`);
    const get = (path: string) => siteResponse(db, new Request(`http://localhost${path}`), () => new Date(NOW));
    return { html: await (await get("/e/gig")).text(), api: (await (await get("/api/events/gig")).json()) as { venue: unknown } };
  };

  test("says the same words as the app and links the metro's own page", async () => {
    const { html } = await page({}, "lat = 17.4472, lng = 78.4005");
    expect(html).toContain("Madhapur metro, Blue Line. About 1.1 km away in a straight line.");
    expect(html).toContain("End time not listed.");
    expect(html).toContain('href="https://hmrl.co.in/train-timings/"');
  });

  test("an approximate point never leaves the server, so there is no distance", async () => {
    const { html, api } = await page({}, "lat = 17.4472, lng = 78.4005, geocode_state = 'approximate'");
    expect(api.venue).toMatchObject({ lat: null, lng: null });
    expect(html).toContain("check how far it is from a metro station");
    expect(html).not.toContain("in a straight line");
  });

  test("nothing for an event with only a date", async () => {
    const { html } = await page({ timeKind: "date-only" }, "lat = 17.4472, lng = 78.4005");
    expect(html).not.toContain("Getting home");
  });
});

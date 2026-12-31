import type { ApiEvent } from "@turnout/contract/events";
import { eventFixture } from "@/model/eventFixture";
import { ASK_LANGUAGES, type AskLanguage, shareDrafts } from "@/model/shareDrafts";
import { event as copy } from "./event";

const URL = "https://go.example.com/e/monsoon-theory";
const NOW = Date.parse("2026-12-28T12:00:00+05:30");
const MADHAPUR = { lat: 17.4472, lng: 78.4005 };

const drafts = (over: Partial<ApiEvent> = {}, now = NOW) =>
  shareDrafts(eventFixture({ starts_at_local: "2027-01-02T19:00:00+05:30", ...over }), URL, now, copy.send.plan);
const plan = (over?: Partial<ApiEvent>, now?: number) => drafts(over, now)?.plan;
const askIn = (language: AskLanguage, over?: Partial<ApiEvent>, to: string | null = null) => {
  const facts = drafts(over)?.facts;
  return facts && copy.send.ask[language].write(facts, to);
};
const ask = (over?: Partial<ApiEvent>) => askIn("en", over);
const venue = (over: Partial<ApiEvent["venue"]>) => ({ venue: { name: "Phoenix Arena", area: "hitec-city", ...MADHAPUR, ...over } });
const BARE = { ...venue({ lat: null, lng: null }), organiser: null };

describe("shareDrafts", () => {
  it("writes every fact it has, one to a line, and the question in one", () => {
    expect(plan({ ...venue({}), ends_at: "2027-01-02T17:00:00.000Z" })).toBe(
      [
        "I'm going to The Monsoon Theory",
        "Sat 2 Jan, 7:00 PM",
        "Phoenix Arena, Hitec City",
        "Map: https://www.google.com/maps/search/?api=1&query=17.4472%2C78.4005",
        "Hosted by Monsoon Collective",
        "Ends 10:30 PM",
        "Nearest station: Madhapur metro, Blue Line",
        URL,
      ].join("\n"),
    );
    expect(ask()).toBe(
      `I'm thinking of going to The Monsoon Theory on Sat 2 Jan, 7:00 PM, Phoenix Arena. Want to come? No stress if not.\n${URL}`,
    );
  });

  it("leaves out a host, an end, a point and a station it does not have", () => {
    expect(plan(BARE)).toBe(`I'm going to The Monsoon Theory\nSat 2 Jan, 7:00 PM\nPhoenix Arena, Hitec City\n${URL}`);
  });

  it("names the area when the venue has no name, and no place when there is neither", () => {
    const area = { ...BARE, ...venue({ name: null, lat: null, lng: null }) };
    expect(plan(area)).toContain("\nHitec City\n");
    expect(ask(area)).toContain("7:00 PM, Hitec City. Want");
    const nowhere = { ...BARE, ...venue({ name: null, area: "other", lat: null, lng: null }) };
    expect(plan(nowhere)).toBe(`I'm going to The Monsoon Theory\nSat 2 Jan, 7:00 PM\n${URL}`);
    expect(ask(nowhere)).toContain("7:00 PM. Want");
  });

  it("does not say the area twice", () => {
    expect(plan(venue({ name: "Phoenix Arena, HITEC City" }))).toContain("\nPhoenix Arena, HITEC City\n");
  });

  it("says the day with an end after midnight, and nothing for one before the start", () => {
    expect(plan({ ends_at: "2027-01-02T20:00:00.000Z" })).toContain("\nEnds Sun 3 Jan, 1:30 AM\n");
    expect(plan({ ends_at: "2027-01-02T12:00:00.000Z" })).not.toContain("Ends");
    expect(plan({ ends_at: "soon" })).not.toContain("Ends");
  });

  it.each([
    ["all day", { starts_at_local: "2027-01-02", is_all_day: true }],
    ["at midnight sharp", { starts_at_local: "2027-01-02T00:00:00+05:30" }],
  ])("gives only the day for an event %s, all of that day", (_name, over) => {
    expect(plan({ ...BARE, ...over })).toBe(`I'm going to The Monsoon Theory\nSat 2 Jan\nPhoenix Arena, Hitec City\n${URL}`);
    expect(ask(over)).toContain("on Sat 2 Jan, Phoenix Arena.");
    expect(plan({ ...over, ends_at: "2027-01-02T18:00:00.000Z" })).not.toContain("Ends");
    expect(plan({ ...over, ends_at: "2027-01-04T18:00:00.000Z" })).toContain("\nEnds Mon 4 Jan\n");
    expect(drafts(over, Date.parse("2027-01-02T23:59:00+05:30"))).not.toBeNull();
    expect(drafts(over, Date.parse("2027-01-03T00:00:00+05:30"))).toBeNull();
  });

  it("reads an end with no time as a day", () => {
    expect(plan({ ends_at: "2027-01-05" })).toContain("\nEnds Tue 5 Jan\n");
  });

  it("offers nothing once the event has begun or is over", () => {
    const over = { ends_at: "2027-01-02T17:00:00.000Z" };
    expect(drafts(over, Date.parse("2027-01-02T18:59:00+05:30"))).not.toBeNull();
    expect(drafts(over, Date.parse("2027-01-02T19:00:00+05:30"))).toBeNull();
    expect(drafts(over, Date.parse("2027-01-05T19:00:00+05:30"))).toBeNull();
  });

  it("keeps a very long title and its emoji whole", () => {
    const title = `${"A very long evening of songs ".repeat(12)}👩‍👩‍👧 Ready?`;
    expect(plan({ title })?.split("\n")[0]).toBe(`I'm going to ${title}`);
    expect(ask({ title })).toContain(`going to ${title} on Sat 2 Jan`);
  });

  it("never says booked, unknown or a word about safety", () => {
    for (const text of [plan(), ask(), plan(BARE)]) expect(text).not.toMatch(/book|unknown|safe|null|undefined/i);
  });
});

describe("asking someone along in Hindi and Telugu", () => {
  const at = (clock: string) => ({ ...venue({}), starts_at_local: `2027-01-02T${clock}:00+05:30` });
  const start = (language: AskLanguage, clock: string) => /Sat 2 Jan, (.*), Phoenix/.exec(askIn(language, at(clock)) ?? "")?.[1];

  it("asks first, then gives the facts, then the link", () => {
    expect(askIn("hi", at("19:00"))).toBe(
      `Saath chalte? The Monsoon Theory, Sat 2 Jan, shaam 7 baje, Phoenix Arena, Hitec City. Nahi hua toh koi baat nahi.\n${URL}`,
    );
    expect(askIn("te", at("19:00"))).toBe(
      `Kalisi veldama? The Monsoon Theory, Sat 2 Jan, sayantram 7 gantalaki, Phoenix Arena, Hitec City. Kudarakapothe parledu.\n${URL}`,
    );
  });

  it("begins with the name, in any script, and calls the link an invite", () => {
    expect(askIn("hi", {}, "Priya")).toMatch(/^Priya, saath chalte\? .*\nInvite: https:/s);
    expect(askIn("te", {}, "\u0c32\u0c24")).toMatch(/^\u0c32\u0c24, kalisi veldama\? .*\nInvite: https:/s);
  });

  it.each([
    ["09:00", "subah 9 baje", "podduna 9 gantalaki"],
    ["10:30", "subah 10:30 baje", "podduna 10:30 ki"],
    ["12:00", "dopahar 12 baje", "madhyahnam 12 gantalaki"],
    ["13:00", "dopahar 1 baje", "madhyahnam 1 gantaki"],
    ["16:05", "shaam 4:05 baje", "sayantram 4:05 ki"],
    ["19:30", "shaam 7:30 baje", "sayantram 7:30 ki"],
    ["20:00", "raat 8 baje", "ratri 8 gantalaki"],
    ["00:30", "12:30 AM", "12:30 AM"],
  ])("says %s as people do", (clock, hindi, telugu) => {
    expect(start("hi", clock)).toBe(hindi);
    expect(start("te", clock)).toBe(telugu);
  });

  it("gives only the day when there is no time, no place when there is none, and the first of several days", () => {
    const over = {
      ...venue({ name: null, area: "other" }),
      starts_at_local: "2027-01-02",
      is_all_day: true,
      ends_at: "2027-01-04T18:00:00.000Z",
    };
    expect(askIn("hi", over)).toContain("chalte? The Monsoon Theory, Sat 2 Jan. Nahi");
    expect(askIn("te", over)).toContain("veldama? The Monsoon Theory, Sat 2 Jan. Kudarakapothe");
  });

  it.each(ASK_LANGUAGES)("keeps the title whole and ends on the one link in %s", (language) => {
    for (const title of [
      "Are you ready?",
      "Tea, verse & more...",
      "\u0c38\u0c02\u0c17\u0c40\u0c24 \u0c38\u0c02\u0c27\u0c4d\u0c2f",
      "Loud NIGHT!",
      "To be continued…",
    ])
      for (const to of [null, "Priya"])
        for (const over of [at("19:30"), BARE, { ...venue({ name: null, area: "other" }), starts_at_local: "2027-01-02" }]) {
          const text = askIn(language, { ...over, title }, to) ?? "";
          expect(text).toContain(title);
          expect(text).not.toMatch(/[.?!…],/);
          expect(text.split(URL)).toHaveLength(2);
          expect(text.endsWith(URL)).toBe(true);
          expect(text).not.toMatch(/null|undefined|\u2014| ,|\b(yaar|bhai|miya|chaleg[ai])\b/);
        }
  });
});

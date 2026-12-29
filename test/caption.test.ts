import { describe, expect, test } from "bun:test";
import { type CaptionFacts, readCaption, type Words } from "../src/ingestion/caption.js";
import { toIstOffset } from "../src/utils/time.js";

// Every caption here is made up, in the shapes hosts write.

/** A Monday, 11:30 AM in India. */
const POSTED = "2026-12-28T06:00:00.000Z";
const read = (caption: string, posted = POSTED) => readCaption(caption, posted);

const clock = (iso: string | null) => (iso === null ? "-" : toIstOffset(iso).slice(5, 16));
const day = (caption: string, posted = POSTED) => read(caption, posted).dates.map((date) => date.day);
/** Each date as "day start end", in India time. "-" is not filled. */
const times = (caption: string) => read(caption).dates.map((date) => `${date.day.slice(5)} ${clock(date.startsAt)} ${clock(date.endsAt)}`);

/** Each fact's words stand in the caption exactly where it says. */
function expectWords(caption: string, facts: CaptionFacts) {
  const all: (Words | null)[] = [facts.title, facts.venue, facts.address, facts.price, facts.link, ...facts.dates.flatMap((d) => d.from)];
  for (const words of all) if (words) expect(caption.substring(words.at, words.at + words.words.length)).toBe(words.words);
}

test("a regular post gives every fact with its words, in styled letters too", () => {
  const caption = [
    "🏺✨ The Quiet Clay Evening ✨",
    "Come make a small bowl with us, no experience needed!",
    "📅 𝗦𝘂𝗻𝗱𝗮𝘆, 𝟯𝗿𝗱 𝗝𝗮𝗻𝘂𝗮𝗿𝘆",
    "⏰ 5 PM – 8 PM",
    "📍 Moss Room, Road No. 9, Banjara Hills",
    "🎟️ ₹499/- per person",
    "☕ ₹200 OFF on your coffee",
    "Book: https://tickets.example.com/clay?x=1.",
    "#clay #hyderabad2027",
  ].join("\n");
  const facts = read(caption);
  expect(facts).toMatchObject({
    title: { value: "The Quiet Clay Evening" },
    dates: [
      {
        day: "2027-01-03",
        startsAt: "2027-01-03T11:30:00.000Z",
        endsAt: "2027-01-03T14:30:00.000Z",
        timeFound: true,
        from: [{ words: "𝟯𝗿𝗱 𝗝𝗮𝗻𝘂𝗮𝗿𝘆" }, { words: "5 PM – 8 PM" }],
      },
    ],
    venue: { value: "Moss Room" },
    address: { value: "Road No. 9, Banjara Hills" },
    price: { value: 499, words: "₹499/-" },
    link: { value: "https://tickets.example.com/clay?x=1" },
    warnings: [],
  });
  expectWords(caption, facts);
});

describe("the day", () => {
  test.each([
    ["3rd January", "2027-01-03"],
    ["January 3rd", "2027-01-03"],
    ["3rd of January", "2027-01-03"],
    ["Jan 2nd | Saturday", "2027-01-02"],
    ["Sunday, January 3", "2027-01-03"],
    ["3rd January(Sunday)", "2027-01-03"],
    ["Friday, 1 Jan", "2027-01-01"],
    ["3/1/2027", "2027-01-03"],
    ["03-01-27", "2027-01-03"],
    ["7th February 2027", "2027-02-07"],
    ["January 22", "2027-01-22"],
    ["28 December", "2026-12-28"],
  ])("%s", (words, want) => {
    expect(day(`📅 ${words}`)).toEqual([want]);
    expect(day(`Date: ${words}`)).toEqual([want]);
  });

  test("a number after the month is a day, never a year, and the year is the next one it fits", () => {
    expect(day("📅 Sunday, November 22", "2026-11-18T06:00:00.000Z")).toEqual(["2026-11-22"]);
  });

  test("a weekday that does not fit leaves the start empty and says so", () => {
    const facts = read("📅 Sunday, 4th January\n⏰ 5 PM");
    expect(facts.dates).toMatchObject([{ day: "2027-01-04", startsAt: null, endsAt: null, timeFound: true }]);
    expect(facts.warnings.join()).toContain("not the weekday");
  });

  test.each([
    ["This Saturday, 5 PM at the terrace", ["01-02 01-02T17:00 -"]],
    ["See you tomorrow at 7:30 pm!", ["12-29 12-29T19:30 -"]],
    ["Happening today, 8 PM", ["12-28 12-28T20:00 -"]],
    // Posted on a Monday.
    ["This Monday, 5 PM", []],
    ["Book your place today, before 5 PM", []],
    ["Even today I think of my first meet up", []],
  ])("a day counted from the post: %s", (caption, want) => expect(times(caption)).toEqual(want));

  test.each([
    "📅 January\n⏰ 5 PM",
    "📅 More dates soon!",
    "📅 Sunday\n⏰ 5 PM",
    "📅 31st February, 5 PM",
    "📅 1/25/2027, 5 PM",
    "📅 Every Saturday till 31st January\n⏰ 5 PM",
    "📅 Registrations close 3rd January",
    "📅 27 December, 5 PM",
  ])("no day, and a warning: %s", (caption) => {
    const facts = read(caption);
    expect(facts.dates).toEqual([]);
    expect(facts.warnings).not.toEqual([]);
  });

  test.each(["📅 31st December – 1st January", "📅 2nd to 4th January, 10 AM", "📅 2nd Jan, 3 PM – 3rd Jan, 11 AM"])(
    "several days give no start: %s",
    (caption) => {
      const facts = read(caption);
      expect(facts.dates).toHaveLength(1);
      expect(facts.dates[0]?.startsAt).toBeNull();
      expect(facts.warnings.join()).toContain("several days");
    },
  );

  test("a line that marks the date wins over a date in the text, and a post of a new date fills nothing", () => {
    expect(day("The rush is on 1st and 2nd January.\n📅 3rd January")).toEqual(["2027-01-03"]);
    expect(times("Postponed!\n📅 10th January, 5 PM")).toEqual(["01-10 - -"]);
  });

  test.each([
    "What an evening! Thank you to everyone who came, on 28 December at 5 PM it was full.",
    "We were there on 3rd January and it was magic",
    "Our 250th meetup, 10 years, 50 games, open 24/7",
    "Swipe for 2D and 3D prints, DM for orders",
    "You may 5 times try, at 5 PM",
    "",
  ])("a post that announces nothing has no date: %s", (caption) => expect(day(caption)).toEqual([]));
});

describe("the time", () => {
  test.each([
    ["5 PM – 8 PM", "01-03T17:00 01-03T20:00"],
    ["7–9pm", "01-03T19:00 01-03T21:00"],
    ["4 to 6 PM", "01-03T16:00 01-03T18:00"],
    ["11-2 PM", "01-03T11:00 01-03T14:00"],
    ["3:30 PM – 6:00 PM", "01-03T15:30 01-03T18:00"],
    ["12 PM onwards", "01-03T12:00 -"],
    ["12 noon - 4 PM", "01-03T12:00 01-03T16:00"],
    ["19:00", "01-03T19:00 -"],
    ["19:00 - 21:30", "01-03T19:00 01-03T21:30"],
    ["9 PM – 1 AM", "01-03T21:00 01-04T01:00"],
    ["8 PM - 12 AM", "01-03T20:00 01-04T00:00"],
    ["Doors open 6 PM, show 7 PM", "01-03T19:00 -"],
    ["5 PM sharp, reach by 4:30 PM", "01-03T17:00 -"],
    ["7 PM till late", "01-03T19:00 -"],
    // Not one start, or not one we can tell.
    ["6 & 8 PM", "- -"],
    ["11 AM – 1 PM | 3 PM – 5 PM", "- -"],
    ["7-9", "- -"],
    ["8-12 PM", "- -"],
    ["10-12 AM", "- -"],
    ["12 AM", "- -"],
    ["till 9 PM", "- -"],
  ])("%s", (words, want) => {
    expect(times(`📅 3rd January\n⏰ ${words}`)).toEqual([`01-03 ${want}`]);
    expect(times(`📅 3rd January, ${words}`)).toEqual([`01-03 ${want}`]);
  });

  test("a date with no time shows the day and says so", () => {
    const facts = read("📅 3rd January | Moss Stadium\n🚌 The bus leaves at 5 AM");
    expect(facts.dates).toMatchObject([{ day: "2027-01-03", startsAt: null, timeFound: false }]);
    expect(facts.warnings).toEqual(["No start time found."]);
    expect(facts.venue?.value).toBe("Moss Stadium");
  });

  test("each date takes its own time, or the one they share", () => {
    expect(times("📅 3 Jan, 5 PM\n📅 10 Jan, 6 PM")).toEqual(["01-03 01-03T17:00 -", "01-10 01-10T18:00 -"]);
    expect(times("📅 3rd & 10th January\n⏰ 5 PM")).toEqual(["01-03 01-03T17:00 -", "01-10 01-10T17:00 -"]);
    expect(times("📅 3 Jan\n⏰ 5 PM\n📍 Moss Room\n📅 10 Jan\n📍 Fern Hall")).toEqual(["01-03 01-03T17:00 -", "01-10 - -"]);
    expect(times("Time: 6 PM\nDate: 3rd Jan")).toEqual(["01-03 01-03T18:00 -"]);
    expect(times("Sat 2 Jan 7 AM, Sun 3 Jan 8 AM")).toEqual(["01-02 - -", "01-03 - -"]);
  });
});

describe("the price", () => {
  test.each([
    ["Entry ₹499", 499],
    ["Rs 1,499 per person", 1499],
    ["Rs. 499", 499],
    ["499/- only", 499],
    ["INR 499", 499],
    ["Free entry!", 0],
    ["Entry: Free", 0],
    ["₹499\n🎁 ₹250 OFF coupon at the cafe", 499],
    ["₹250 OFF for the first ten", null],
    ["Win a prize of ₹5,000", null],
    ["₹500 deposit, given back", null],
    ["₹499 / ₹799", null],
    ["₹499-799", null],
    ["Adults ₹499\nKids ₹299", null],
    ["₹999 per couple", null],
    ["₹499 onwards", null],
    ["₹1.5k", null],
    ["Free entry for students", null],
    ["Feel free to come, free coffee and sugar-free cake", null],
    ["Not a free event", null],
    ["Call 98765 for 2 passes", null],
  ])("%s", (line, want) => expect(read(`Clay night\n📅 3 Jan\n${line}`).price?.value ?? null).toBe(want));
});

describe("the place, the link and the title", () => {
  test.each([
    ["📍 Moss Room", "Moss Room", null],
    ["Venue: Moss Room, Madhapur", "Moss Room", "Madhapur"],
    ["📍 Jubilee Hills", null, "Jubilee Hills"],
    ["📍 Opposite the big clock, Madhapur", null, "Opposite the big clock, Madhapur"],
    ["📍 Moss Room\n📍 Fern Hall", null, null],
    ["📍 Limited seats!", null, null],
    ["📍 Route: Here ➝ There", null, null],
    ["We love cafes", null, null],
  ])("%s", (line, venue, address) => {
    const facts = read(`Clay night\n${line}`);
    expect([facts.venue?.value ?? null, facts.address?.value ?? null]).toEqual([venue, address]);
  });

  test.each([
    ["https://lu.ma/abc", "https://lu.ma/abc"],
    ["https://lu.ma/abc and again https://lu.ma/abc", "https://lu.ma/abc"],
    ["https://lu.ma/abc or https://lu.ma/def", null],
    ["https://www.instagram.com/some.host/ https://wa.me/12025550100 https://maps.google.com/?q=x", null],
    ["http://old.example.com", null],
    ["Link in bio", null],
  ])("%s", (line, want) => expect(read(line).link?.value ?? null).toBe(want));

  test.each([
    ["Something warm is coming.\nBoard Game Night 🎲\nBring a friend", "Board Game Night"],
    ["Hello you!\nCome join us for a gentle Fern and Clay Workshop where we make pots and talk for a long while", "Fern and Clay Workshop"],
    ["We are back.", "We are back"],
    ["#clay #art", null],
  ])("the title of %s", (caption, want) => expect(read(caption).title?.value ?? null).toBe(want));
});

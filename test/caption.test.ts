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
  test("a printed day that has passed is told apart from no day, in the year it was meant", () => {
    expect(read("Clay evening\n📅 20 December").passed).toEqual([{ day: "2026-12-20", hasYear: false }]);
    expect(read("Clay evening\n📅 3 October 2026 and 3 January").passed).toEqual([{ day: "2026-10-03", hasYear: true }]);
    expect(read("Clay evening\n📅 3 January").passed).toEqual([]);
    expect(read("Clay evening").passed).toEqual([]);
  });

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

describe("a time that is not the event's", () => {
  const NONE = "- -";
  test.each([
    // Another day on the same line.
    ["We are closed on 1 January. See you on 2 January at 6 PM", [`01-01 ${NONE}`, `01-02 ${NONE}`]],
    ["The workshop on 2 January, 6 PM. Kit pickup 1 January.", [`01-01 ${NONE}`, `01-02 ${NONE}`]],
    ["Auditions: 30 December 6 PM. Show: 10 January", [`12-30 ${NONE}`, `01-10 ${NONE}`]],
    ["Closed on 1 January, see you on 2 January\n⏰ 6 PM", [`01-01 ${NONE}`, `01-02 ${NONE}`]],
    ["Time: 6 PM\nClosed on 1 January, see you on 2 January", [`01-01 ${NONE}`, `01-02 ${NONE}`]],
    ["We are closed on 1 January\nSee you on 2 January\n⏰ 6 PM", [`01-01 ${NONE}`, "01-02 01-02T18:00 -"]],
    ["On 20 December at 6 PM we sang. The next one is 5 January", [`01-05 ${NONE}`]],
    // One list still shares its time.
    ["📅 Sat, 2 January and Sun, 3 January, 6 PM", ["01-02 01-02T18:00 -", "01-03 01-03T18:00 -"]],
    ["📅 Saturday 2 January\n📅 Sunday 3 January\n⏰ 6 PM", ["01-02 01-02T18:00 -", "01-03 01-03T18:00 -"]],
    // The sale opens.
    ["Bookings open tomorrow at 10 AM! Moss Fest is in February.", []],
    ["Tickets drop tomorrow 10 AM. Join us at Moss Fest.", []],
    ["We open bookings tomorrow, 10 AM", []],
    ["Pre-sale starts 2 January, 12 PM. Moss Fest, 14 February, Blue Hall", [`02-14 ${NONE}`]],
    ["On 2 January, 12 PM, tickets go live", [`01-02 ${NONE}`]],
    ["📅 9 January, Blue Hall\n⏰ Bookings open 10 AM", [`01-09 ${NONE}`]],
    ["Tickets are live! See you tomorrow at 7 PM", ["12-29 12-29T19:00 -"]],
    // The doors.
    ["📅 9 Jan\n⏰ 6 PM doors open", [`01-09 ${NONE}`]],
    ["📅 9 Jan\n⏰ 6 PM (gates open)", [`01-09 ${NONE}`]],
    ["📅 9 Jan\n⏰ 6 PM entry", [`01-09 ${NONE}`]],
    ["📅 9 Jan\n⏰ 6 PM doors, 7 PM show", ["01-09 01-09T19:00 -"]],
    ["📅 9 Jan\n⏰ 6 PM, entry free", ["01-09 01-09T18:00 -"]],
    // What has been, and a day that changed.
    ["Throwback to our 5 January jam session at 7 PM. More coming.", []],
    ["Throwback!\nJam session, 5 January, 7 PM", [`01-05 ${NONE}`]],
    ["90s Throwback Night\n📅 9 January, 7 PM", ["01-09 01-09T19:00 -"]],
    ["Clay Evening now on 10 January 5 PM (earlier 9 January)", [`01-09 ${NONE}`, `01-10 ${NONE}`]],
    ["Not on 9 January but 10 January, 5 PM", [`01-09 ${NONE}`, `01-10 ${NONE}`]],
    ["Not on 10 January\n📅 9 January, 5 PM", [`01-09 ${NONE}`]],
    ["Come 10 minutes earlier\n📅 9 January, 5 PM", ["01-09 01-09T17:00 -"]],
  ])("%s", (caption, want) => {
    expect(times(caption)).toEqual(want);
    if (want.some((date) => date.endsWith(NONE))) expect(read(caption).warnings).not.toEqual([]);
  });

  test("a line read by its weekday alone has no warning, and one we cannot read has", () => {
    const facts = read("📅 This Friday\n⏰ 7 PM\n📍 Blue Hall");
    expect(facts.dates).toMatchObject([{ startsAt: "2027-01-01T13:30:00.000Z" }]);
    expect(facts.warnings).toEqual([]);
    expect(read("📅 Friday\n⏰ 7 PM").warnings.join()).toContain("no day we can read");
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
    ["Materials ₹300 extra", null],
    ["Lunch ₹300", null],
    ["₹300 for lunch", null],
    ["Material kit ₹350 (optional)", null],
    ["Entry ₹499\nParking ₹50", 499],
    ["₹499 per person with lunch and materials", 499],
    ["₹10,000 up for grabs!", null],
    ["Our partner gives ₹150 at checkout", null],
    ["Team of 4: ₹800", null],
    ["₹2000 for 3 sessions", null],
    ["₹499 for 3 hours", 499],
    ["Course fee ₹4500 per month", null],
    ["Early bird ₹799 till 3 January", null],
    ["Early-Bird offer\n₹799 only", null],
    ["Free entry on purchase of a drink", null],
    ["Buy a drink and get free entry", null],
    ["Free entry if you come early", null],
    ["Free entry on Saturday", 0],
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
    ["DM to join https://wa.link/abc123", null],
    ["http://old.example.com", null],
    ["Menu: https://menu.example.com/moss", null],
    ["Our story: https://moss.example.com", null],
    ["https://moss.example.com", null],
    ["Register here 👉 https://moss.example.com/f", "https://moss.example.com/f"],
    ["Tickets:\n\nhttps://moss.example.com/f", "https://moss.example.com/f"],
    ["Menu: https://menu.example.com/moss | Book: https://moss.example.com/f", "https://moss.example.com/f"],
    ["Link in bio", null],
  ])("%s", (line, want) => expect(read(line).link?.value ?? null).toBe(want));

  test.each([
    ["Something warm is coming.\nBoard Game Night 🎲\nBring a friend", "Board Game Night"],
    ["Hello you!\nCome join us for a gentle Fern and Clay Workshop where we make pots and talk for a long while", "Fern and Clay Workshop"],
    ["We are back.", "We are back"],
    ["Join us for Great Cat Meet on Sunday", "Great Cat Meet"],
    ["Join us for The Mandolin Salon Hour with friends", "The Mandolin Salon Hour"],
    ["Say hello to Under The Moon where we sing", "Under The Moon"],
    ["#clay #art", null],
  ])("the title of %s", (caption, want) => expect(read(caption).title?.value ?? null).toBe(want));
});

describe("shapes that ads use", () => {
  test("a price from a day on is not the day of the event", () => {
    expect(day("Knife course on 10 April 2027\n₹800 until 31 December, ₹900 from 1 January")).toEqual(["2027-04-10"]);
  });
  test("a start and an end in the same half of the day, the wrong way round, give no start", () => {
    expect(times("📅 4th January\n⏰ 11:00 PM – 3:00 PM")).toEqual(["01-04 - -"]);
    expect(times("📅 4th January\n⏰ 8 PM – 1 AM")).toEqual(["01-04 01-04T20:00 01-05T01:00"]);
  });
  test("600.00 INR is 600 rupees, not free", () => expect(read("Fee: 600.00 INR").price?.value).toBe(600));
  test.each([
    ["📍 Banjara Hills & HITEC City", null, "Banjara Hills & HITEC City"],
    ["📍 Hitech City, Hyderabad", null, "Hitech City, Hyderabad"],
    ["📍 Plot No. 7, Jubilee Hills", null, "Plot No. 7, Jubilee Hills"],
    ["📍 From Hyderabad", null, "From Hyderabad"],
  ])("%s names no place", (line, venue, address) => {
    const facts = read(line);
    expect([facts.venue, facts.address?.value]).toEqual([venue, address]);
  });
});

describe("the name of the event", () => {
  const LIST = "What waits for you\n🎧 Live DJ & Party Vibes\n🥾 Trekking Experience\n☕ Evening Hi-Tea\n📅 3rd January";
  test.each([
    // What the evening has is not its name.
    [
      `Get ready for an electric New Year's Eve at FERN Club & Kitchen featuring MOSS MUSIC!\n${LIST}`,
      "New Year's Eve at FERN Club & Kitchen",
    ],
    [`Join The Moss Walkers for a New Year Camping Night at Fern Hills!\n${LIST}`, "New Year Camping Night at Fern Hills"],
    [`NEW YEAR 2027 – UNDER THE STARS AT FERN!\n${LIST}`, "NEW YEAR 2027 – UNDER THE STARS AT FERN"],
    [`Come and sit with us.\n${LIST}`, "Come and sit with us"],
    ["This is for you! ✅ Games ✅ DJ Night ✅ Dinner", "This is for you! ✅ Games ✅ DJ Night ✅ Dinner".replace(/ ✅/g, "")],
    // A list that opens the post opens with its name.
    ["🏺 Clay Evening\n🎨 Make a bowl\n☕ Drink coffee\n📅 3rd January", "Clay Evening"],
    // A batch, a number, a rule, a slogan.
    [
      "Step into the world of fern dancing!\nEvening Batch: 5:30 PM – 7:00 PM\nCome explore, move and experience it",
      "Step into the world of fern dancing",
    ],
    ["🍩 EGGLESS BUN & DONUT MASTERCLASS 🍩\nNO BAKING EXPERIENCE REQUIRED!", "EGGLESS BUN & DONUT MASTERCLASS"],
    ["ONE NIGHT. ENDLESS FUN.\nCome to **MOSS GOLD GALA**, a night of music", "MOSS GOLD GALA"],
    ["Event ID:12345\nFern Hall, Madhapur", "Fern Hall, Madhapur"],
    // What stands after the name.
    ["Fern Drawing Workshop On 3rd January 2027", "Fern Drawing Workshop"],
    ["FERN DRAWING WORKSHOP IS BACK IN HYDERABAD!", "FERN DRAWING WORKSHOP"],
    ["FERN NIGHT PARTY @ JUST ₹199!", "FERN NIGHT PARTY"],
    ["FERN ART TRAINING – Hyderabad", "FERN ART TRAINING"],
    ["Fern Night 2027", "Fern Night 2027"],
    ["Tickets are out!\nRegister | Moss Kids Fest 2027 in Hyderabad | Some Site", "Moss Kids Fest 2027"],
    // A name inside a sentence.
    ["Thinking of art?\nJoin Fern Education Expo Hyderabad and meet the teachers", "Fern Education Expo Hyderabad"],
    ["Calling all shops!\nJoin the Fern Franchise Show 2026, an exclusive platform", "Fern Franchise Show 2026"],
    ["From the people behind it comes The Mossender, one of the biggest", "The Mossender"],
    ["The group chat agreed.\nSee you at The Mossender!", "The Mossender"],
    ["Join The Mossender and bring your shop", "The Mossender"],
    ["Fern lovers! FERNEX India 2027 tickets are out", "FERNEX India 2027"],
    ["Dance with us!\n📅 Fern Fest, 9-10 January 2027", "Fern Fest"],
    ["HYDERABAD, SOMETHING BIG IS COMING! Dr. Fern Mossman is coming LIVE on 9 January", "Dr. Fern Mossman"],
    // The place after "at" is not the event, and a verb starts no name.
    ["Make a pot with us at The Fern Room", "Make a pot with us at The Fern Room"],
    ["Walk Fern Hill from home", "Walk Fern Hill from home"],
    ["Learn Block Printing in a day\n10 January 2027\nSee you at Moss Studio, Madhapur", "Learn Block Printing in a day"],
    ["Learn to throw on the wheel\nSee you at the Moss Cafe", "Learn to throw on the wheel"],
    ["Learn to throw on the wheel\nSee you at FERN LAKE, Kukatpally", "Learn to throw on the wheel"],
    // A day that opens the line is a part of the name, unless a bar ends it.
    ["31st December Party Night", "31st December Party Night"],
    ["26th January Freedom Run", "26th January Freedom Run"],
    ["3rd January | Clay Workshop", "Clay Workshop"],
    ["Come with us this 26th January Freedom Run in the park", "Freedom Run"],
    // A greeting, then the name and the facts, each with its mark.
    ["Hello folks!\n🎤 Fern Open Mic Night\n🎟 Entry free\n🍺 Drinks at the bar\n📅 10 January 2027", "Fern Open Mic Night"],
    ["It is that time again\n🎨 Gold Leaf Workshop\n🎟 Limited seats\n💸 ₹499", "Gold Leaf Workshop"],
    ["Hello folks!\n🎤 Fern Open Mic Night\n🍿 Snacks\n🍺 Drinks at the bar", "Fern Open Mic Night"],
    // The name of another evening is no better than the whole sentence.
    [
      "After a full house at Fern Comedy Night, we are back with Moss Mat Maano",
      "After a full house at Fern Comedy Night, we are back with Moss Mat Maano",
    ],
    ["From the makers of Fern Flea Market comes Moss Santhe", "From the makers of Fern Flea Market comes Moss Santhe"],
    ["Our Christmas Party was wild. Next up: Fern Trivia", "Fern Trivia"],
  ])("%s", (caption, want) => {
    const facts = read(caption);
    expect(facts.title?.value).toBe(want);
    expectWords(caption, facts);
  });
});

describe("a place that no line marks", () => {
  test.each([
    ["Fern Mossman is live on 9 January at MOSS Grounds, Hyderabad!", "MOSS Grounds", "Hyderabad"],
    ["Flea Market at FERN LAKE, Kukatpally!", "FERN LAKE", "Kukatpally"],
    ["The class is at **The Fern Academy**.\n📍 Banjara Hills & HITEC City", "The Fern Academy", "Banjara Hills & HITEC City"],
    ["The class is at Fern Studio. See you at the Fern Studio!", "Fern Studio", null],
    ["9 January 2027 | FERNEX, Hyderabad.", "FERNEX", "Hyderabad"],
    ["📍 Hyderabad – Fern Hotel", "Fern Hotel", null],
    ["📍 Hyderabad – Madhapur", null, "Hyderabad – Madhapur"],
    ["📍 Fern Nagar (Moss City), Hyderabad", null, "Fern Nagar (Moss City), Hyderabad"],
    ["📍 Fernory (Moss House), Madhapur, Hyderabad", "Fernory (Moss House)", "Madhapur, Hyderabad"],
    ["📍 Beautiful location surrounded by two lakes.", null, "Beautiful location surrounded by two lakes"],
    // A marked line still wins.
    ["We met at Fern Cafe.\n📍 Moss Room", "Moss Room", null],
    // Not where people meet, or not said plainly.
    ["Our teacher trained at Fern College", null, null],
    ["Thank you all, we were at Fern Cafe", null, null],
    ["We start at Fern", null, null],
    ["Come at Sunrise, Madhapur is quiet", null, null],
    ["9 January 2027 | Saturday", null, null],
    ["3 January 2027 | Clay Workshop, Madhapur", null, null],
    ["3 January 2027 | WORKSHOP, Madhapur", null, null],
    ["3 January | Free Entry, Hyderabad", null, null],
    ["3 January 2027 | Bread Workshop, Hyderabad\nIt is at Moss Studio, Madhapur", "Moss Studio", "Madhapur"],
    ["Live at Moss Club, Gachibowli on Saturday", "Moss Club", "Gachibowli"],
    ["Party at Fern Club & Kitchen", "Fern Club & Kitchen", null],
    ["Taught by Asha, pastry chef at The Moss Hotel.\nBread Workshop", null, null],
    ["Meet Asha, head of design at Fern College", null, null],
    ["Pick up tickets at Fern Cafe\nBread Workshop", null, null],
    ["Collect your kit at Moss Studio before the walk", null, null],
    ["10% off at Moss Restaurant for all guests", null, null],
    ["Thanks to the team at Moss Cafe for the sweets", null, null],
    ["Powered by @ Moss Resort", null, null],
    ["Asha teaches pottery at Fern Academy, Hyderabad", null, null],
    ["Asha, formerly at Fern Hotel", null, null],
    // The host says that the place is not known yet.
    ["Clay Evening at Moss Cafe, Madhapur. Venue: to be announced", null, null],
    ["Clay Evening\n📍 To be announced", null, null],
  ])("%s", (caption, venue, address) => {
    const facts = read(caption);
    expect([facts.venue?.value ?? null, facts.address?.value ?? null]).toEqual([venue, address]);
    expectWords(caption, facts);
  });

  test.each([
    "Paint at Fern Cafe on 3 January, then at Moss Studio on 4 January",
    "Live at Moss Club, Gachibowli and at Fern Hall, Kompally",
    "Live at Moss Hall, Banjara Hills on Saturday and at Fern Hall, Kompally on Sunday",
    "Workshops at Moss Studio, Kondapur and Fern Cafe, Madhapur",
    "Workshops at Moss Studio and Fern Cafe",
  ])("two places in the sentences give none, and a warning: %s", (caption) => {
    const facts = read(caption);
    expect(facts.venue).toBeNull();
    expect(facts.warnings).toContain("It names several places.");
  });
});

test("an ad whose lines for the place, the day and the title are not about Hyderabad says so", () => {
  const warns = (caption: string, isAd = true) =>
    readCaption(caption, POSTED, isAd).warnings.some((warning) => warning.includes("Check where it is"));
  const party = "FERN BLAST PARTY\n🎸 Live: The Moss Band – Hyderabad\n📅 31st December 2026";
  expect(warns(`${party}\n📍 Fern Hall, Mosstown`)).toBe(true);
  expect(warns(`${party}\n📍 Fern Hills\n🚌 Transport from Hyderabad`)).toBe(true);
  // A post is of a host we chose to follow.
  expect(warns(`${party}\n📍 Fern Hall, Mosstown`, false)).toBe(false);
  expect(warns(`${party}\n📍 Fern Hall, Madhapur`)).toBe(false);
  expect(warns(`${party} | Hyderabad\n📍 Fern Hall`)).toBe(false);
  expect(warns(`${party}\n📍 Fern Hall, Mosstown\nThe best party in Hyderabad`)).toBe(false);
  expect(warns(`${party}\n📍 Fern Hall, Mosstown\nLink: https://fern.example.com/hyderabad`)).toBe(false);
  // A place in another city is one, whoever the ad speaks to.
  expect(warns("Shops in Hyderabad!\nFern Fair\n📅 9 January 2027\n📍 Moss Hotel, Ahmedabad")).toBe(true);
  // The area behind a place in a sentence counts too.
  expect(warns("Fern Fusion comes to town\n10 January 2027\nLive at Moss Club, Gachibowli!")).toBe(false);
  // No place at all is another matter.
  expect(warns(party)).toBe(false);
});

test("a caption says when it holds more times than the starts we read", () => {
  const more = (lines: string) => read(`Clay\n📅 3rd January\n${lines}\n📍 Moss Room`).moreTimes;
  expect(["⏰ 5 PM", "⏰ 5 PM – 8 PM", "Doors open at 4 PM\n⏰ 5 PM", "Bring a friend", "₹300-500 for ages 14 up"].map(more)).not.toContain(
    true,
  );
  const others = [
    "11 AM and 3 PM",
    "6 & 8 PM",
    "11 to 1",
    "At 5:30",
    "Batch 1: 11 AM - 1 PM\nBatch 2: 3 PM - 5 PM",
    "⏰ 5 PM\nA second batch, 7 PM",
  ];
  expect([...others, "⏰ 5 PM\nThen every Sunday"].map(more)).not.toContain(false);
});

test("a line padded by a stranger does not hold up the page", () => {
  const gap = " ".repeat(9000);
  const lines = ["🎉 Fern show~tonight", "Fern show at~x", "Join us for~x", "Register | Fern~x", "at Fern Cafe,~x", "Fern show is~x"];
  const from = performance.now();
  for (const line of lines) read(line.replace("~", gap));
  // About 20 ms. Before, the first line alone did not end in two minutes.
  expect(performance.now() - from).toBeLessThan(2000);
});

test("a line full of loose days is read in one pass over its sentence", () => {
  for (const words of ["1/1,", "1/1-", "1/1&"]) {
    for (const length of [2200, 10_000]) {
      const text = `next sunday 5 pm ${words.repeat(length)}`.slice(0, length);
      // The best of three, because a busy CI machine can stop one of them for a second.
      const times = [0, 1, 2].map(() => {
        const from = performance.now();
        read(text);
        return performance.now() - from;
      });
      // About 20 ms and 60 ms. Before, 0.6 s and 13 s, because every loose day tested the whole sentence again.
      expect(Math.min(...times)).toBeLessThan(length === 2200 ? 200 : 1000);
    }
  }
});

test("a caption that grows when it is made plain is read up to the longest one we take", () => {
  // One character that is 18 letters in plain form, so these 1,000 are more than the 10,000 letters of the longest caption.
  const facts = read(`Fern Show\n${"\ufdfa".repeat(1000)}\n₹499 per person`);
  expect(facts.title?.value).toBe("Fern Show");
  expect(facts.price).toBeNull();
  expect(read(`Fern Show\n${"x".repeat(9900)}\n₹499 per person`).price?.value).toBe(499);
});

test("a line full of dates and times is read in one pass over its times", () => {
  for (const words of ["5 pm 3 jan 5 ", "1/"]) {
    const from = performance.now();
    read(words.repeat(10_000).slice(0, 10_000));
    // Under half a second each. Before, the first took over 8 seconds, because every date read the times of its line again.
    expect(performance.now() - from).toBeLessThan(2000);
  }
});

import { expect, test } from "bun:test";
import { CATEGORIES, classify, isCategory } from "../src/catalog/category.js";

test("source labels decide when they say something useful", () => {
  expect(classify(["Comedy Shows"], "All Star Lineup")).toBe("comedy");
  expect(classify(["Music Shows"], "Friday Night")).toBe("music");
  expect(classify(["Kids"], "Ministry of Kids")).toBe("kids");
  expect(classify(["Classic,Drama,Theatre", "Drama", "Theatre"], "Hamlet Ya Nahi")).toBe("theatre");
});

test("the title decides for the sources that publish no labels at all", () => {
  expect(classify([], "Telugu Standup @Hyderabad")).toBe("comedy");
  expect(classify([], "Dudhsagar Trek from Hyderabad")).toBe("sports");
  expect(classify([], "BOARDGAMING NIGHT")).toBe("community");
  expect(classify([], "Japanese Kintsugi Plate")).toBe("workshop");
  expect(classify([], "Make Your Own Sushi")).toBe("food");
});

test("label noise that names a city or says nothing is ignored", () => {
  // MeraEvents puts the city in the same field as the category.
  expect(classify(["Hyderabad"], "Dhanunjay seepana")).toBe("other");
  expect(classify(["Other", "Hyderabad"], "Marathon 2026")).toBe("sports");
  // Luma sends the calendar an event was posted to, which is not a category.
  expect(classify(["GPU Calendar"], "AI Co-Thinkers")).toBe("other");
});

test("order encodes precedence where two rules both match", () => {
  expect(classify([], "Kids Theatre Workshop")).toBe("kids");
  expect(classify([], "Stand-up comedy theatre show")).toBe("comedy");
  expect(classify([], "Wine Glass Painting")).toBe("workshop");
  expect(classify([], "Wine tasting evening")).toBe("food");
  expect(classify([], "Startup Club Networking")).toBe("community");
});

test("styled unicode and HTML entities in titles are folded before matching", () => {
  expect(classify([], "\u{1D416}\u{1D40E}\u{1D411}\u{1D40A}\u{1D412}\u{1D407}\u{1D40E}\u{1D40F}")).toBe("workshop");
  expect(classify([], "Read, Reflect &amp; Connect Meet-Up")).toBe("community");
});

test("an event that matches nothing lands in other rather than being guessed at", () => {
  expect(classify([], "Non Chalant")).toBe("other");
  expect(classify([], "")).toBe("other");
});

test("every classification is a member of the enum", () => {
  const titles = ["Standup", "Marathon", "Pottery class", "Non Chalant", "DJ Night", "Film Screening"];
  for (const title of titles) expect(CATEGORIES).toContain(classify([], title));
});

test("isCategory rejects a value the filter would not understand", () => {
  expect(isCategory("comedy")).toBe(true);
  expect(isCategory("Comedy Shows")).toBe(false);
});

/** Each title at a venue that says nothing, unless it names one after "@". */
function kinds(cases: Record<string, string>): void {
  const got = Object.keys(cases).map((line) => {
    const [title, venue] = line.split(" @ ");
    return [line, classify([], title!, [], venue ?? "Community Hall")]; // split always gives a first part
  });
  expect(Object.fromEntries(got)).toEqual(cases);
}

test("the venue decides only when the title says nothing, and only where the venue has one kind of evening", () => {
  kinds({
    "Going Nowhere @ The Comedy Theatre: Hyderabad.": "comedy",
    "Ufff... Yellam Sari Agidum @ The Street Comedy Club: Hyderabad": "comedy",
    "Kids Magic Morning @ The Comedy Theatre": "kids",
    "Thursday Special . Element 6 @ Hard Rock Cafe: Hyderabad": "music",
    "Burger Making Workshop @ Hard Rock Cafe: Hyderabad": "workshop",
    // HITEX has concerts and a Christmas park too.
    "Santas Secret Paradise @ HITEX Exhibition Centre": "other",
    "Going Nowhere @ Shilpakala Vedika": "other",
  });
});

test("title words that settle a kind", () => {
  kinds({
    "Telugu Stand\u2010Ups Night": "comedy",
    "Stand - up in Hindi": "comedy",
    "Stand Up Paddling at Dawn": "other",
    "Hyderabad Comic Con 2026": "community",
    "City Tennis League": "sports",
    "Triathlon & Duathlon": "sports",
    "Limited run: Hamlet": "other",
    "Kuchipudi Evening": "theatre",
    "City Theatre Festival": "theatre",
    "Orchestral Qawwali Evening": "music",
    Kirtan: "music",
    "Guitar Night": "music",
    // A class is a class, whatever it teaches.
    "Guitar Workshop": "workshop",
    "Acoustic Guitar Class": "workshop",
    "Drums workshop for beginners": "workshop",
    "Songwriters workshop": "workshop",
    "Kathak Workshops": "workshop",
    "Saturday Live . Band Sample": "music",
    "Resistance Band Class": "workshop",
    "IndExpo Hyderabad": "community",
    "KISAN Agri Show Hyderabad": "community",
    "Pearl & Gem Fair 2027": "community",
    "Life Is Not Fair": "other",
    "Christmas Eve Dinner": "food",
    "Gen AI Course with Python": "workshop",
    "Lunch near the Golf Course": "sports", // a known miss: "golf" is worth it for the tournaments
  });
});

test("a New Year's Eve party is nightlife, and what only mentions the new year is not", () => {
  kinds({
    "Hyderabad NYE 2027": "nightlife",
    "New Year\u2019s Eve at the Arena": "nightlife",
    "INFINITI NewYear 2027": "nightlife",
    "NEW YEAR CARNIVAL 2027": "nightlife",
    "New Year Gala Dinner": "nightlife",
    "Biggest Open Air New Year Celebration": "nightlife",
    "Run Into The New Year": "sports",
    "Picnic Cinema - New Year's Special": "film",
    "New Year's Eve Worship Service": "other",
    "New Year's Eve - The Joy Fest": "community",
    "New Year Resolutions Workshop": "workshop",
    "New Year 2027 Networking Meetup": "community",
    "New Year Celebration Handloom Expo": "community",
    "New Year 2027 Exhibition": "community",
    "New Year 2027 Pottery": "workshop",
    "New Year 2027 Painting Party": "workshop",
    "New Year 2027 Brunch": "food",
    "Telugu New Year Celebrations": "other",
    "Happy New Year Wishes": "other",
  });
});

import { expect, test } from "bun:test";
import { createEditionAction, listEditions, saveEditionAction, siteFromEnv } from "../src/admin/editions.js";
import { CAPTION_MAX, fitText, postKit } from "../src/admin/ui/lib/post-kit.js";
import type { Edition } from "../src/admin/ui/types.js";
import { updateOrganiser } from "../src/catalog/organiser.js";
import { resolveVenueId } from "../src/catalog/venue.js";
import { putEvent } from "../src/ingestion/putEvent.js";
import { memoryDb } from "./helpers.js";

const SITE = "https://site.example.test";
type Item = Edition["items"][number];

const item = (change: Partial<Item> = {}): Item => ({
  eventId: crypto.randomUUID(),
  title: "Jazz night",
  line: "Seats face the band.",
  startsAt: "2026-10-10T13:30:00.000Z",
  timeKind: "timed",
  venueName: "Test Hall",
  area: "Madhapur",
  price: "₹499",
  instagram: null,
  leftOut: null,
  ...change,
});

const edition = (items: Item[], change: Partial<Edition> = {}): Edition => ({
  id: "e",
  slug: "weekend",
  kind: "weekly",
  title: null,
  intro: null,
  firstDay: "2026-10-09",
  lastDay: "2026-10-11",
  state: "published",
  publishedAt: null,
  over: false,
  items,
  ...change,
});

const kit = (items: Item[], change?: Partial<Edition>) => postKit(edition(items, change), SITE);
const count = (text: string, mark: string) => text.split(mark).length - 1;

test("the WhatsApp message has the title, each pick and the address once", () => {
  expect(kit([item({ price: "Free" }), item({ title: "Open mic", price: "Free" })]).whatsapp).toBe(`*Two for the weekend*
Fri, 9 Oct to Sun, 11 Oct

1. *Jazz night*
Sat, 10 Oct, 7:00 PM · Free
Test Hall, Madhapur
Seats face the band.

2. *Open mic*
Sat, 10 Oct, 7:00 PM · Free
Test Hall, Madhapur
Seats face the band.

https://site.example.test/picks/weekend`);
});

test("marks in somebody's words never reach WhatsApp, and stay in the caption", () => {
  const { whatsapp, instagram } = kit([item({ title: " *Open_mic*  `night` ~8~", line: "Bring *one* thing.", venueName: "Hall_2" })]);
  expect(whatsapp).toContain("1. *Open_mic night 8*\n");
  expect(count(whatsapp, "*")).toBe(4);
  for (const mark of ["~", "`"]) expect(whatsapp).not.toContain(mark);
  expect(count(whatsapp, "_")).toBe(2);
  expect(instagram).toContain("1. *Open_mic* `night` ~8~\n");
});

test("a mark that carries a fact is not lost with the marks", () => {
  const said = (line: string) =>
    kit([item({ line })])
      .whatsapp.split("\n")
      .at(-3);
  for (const [line, sent] of [
    ["6~8 PM, or 7 ~ 9 PM, Mon~Fri", "6-8 PM, or 7 - 9 PM, Mon-Fri"],
    ["3*3 basketball on a 3 * 6 m court, *2* 2027", "3x3 basketball on a 3 x 6 m court, 2 2027"],
    ["Rock*roll, it`s on", "Rock roll, it's on"],
    ["Ask @the_hall_ or @a__b. _Come_ __early__", "Ask @the_hall_ or @a__b. Come early"],
    ["_కథల_ సాయంత్రం_2", "కథల సాయంత్రం_2"],
  ] as const)
    expect(said(line)).toBe(sent);
});

test("emoji, Telugu and Hindi stay as they are", () => {
  const titles = ["Tea 🍵 night", "తెలుగు కథల సాయంత్రం", "हिंदी कविता"];
  const { whatsapp, slides } = kit(titles.map((title) => item({ title })));
  for (const title of titles) expect(whatsapp).toContain(`*${title}*`);
  expect(slides.slice(1, -1).map((slide) => slide.title)).toEqual(titles);
});

test("a fact the site does not have is left out, and a day without a time has no time", () => {
  const { whatsapp, instagram, slides } = kit([item({ venueName: null, area: null, price: null, timeKind: "date-only" })]);
  expect(whatsapp).toContain("*Jazz night*\nSat, 10 Oct\nSeats face the band.");
  expect(instagram).toContain("1. Jazz night\nSat, 10 Oct\nSeats face the band.");
  expect(slides[1]).toMatchObject({ lead: "Sat, 10 Oct", facts: [] });
  expect(kit([item({ venueName: "Madhapur Club" })]).whatsapp).toContain("\nMadhapur Club\n");
});

test("the caption names the days, the host and three hashtags", () => {
  const { instagram } = kit([item({ instagram: "paper.lantern", price: "Prices differ" })]);
  expect(instagram).toStartWith("One for the weekend. Hyderabad, Fri, 9 Oct to Sun, 11 Oct.");
  expect(instagram).toContain("Sat, 10 Oct, 7:00 PM · Test Hall, Madhapur · Prices differ\nHost: @paper.lantern\n");
  expect(instagram).toContain(`\n\nLinks: ${SITE}/picks/weekend\n\n#`);
  expect(count(instagram, "#")).toBe(3);
});

test("a caption over the limit loses whole lines from the last pick up, and no pick", () => {
  const line = "word ".repeat(31).trim();
  const items = Array.from({ length: 12 }, (_, n) => item({ title: `Evening number ${n + 1}`, line: `${line} ${n + 1}.` }));
  const { instagram, linesDropped, slides } = kit(items, { kind: "collection", title: "Evenings" });
  expect(instagram.length).toBeLessThanOrEqual(CAPTION_MAX);
  expect(linesDropped).toBeGreaterThan(0);
  for (let n = 1; n <= 12; n += 1) {
    expect(instagram).toContain(`${n}. Evening number ${n}\nSat, 10 Oct`);
    expect(instagram.includes(`${line} ${n}.`)).toBe(n <= 12 - linesDropped);
  }
  // One line more would not fit.
  expect(instagram.length + line.length + 3).toBeGreaterThan(CAPTION_MAX);
  expect(slides).toHaveLength(14);
  expect(slides[0]?.list).toHaveLength(6);
  expect(slides[0]?.list.at(-1)).toBe("and 7 more");
});

test("a pick that is left out is in no text and no slide, and is named in a warning", () => {
  const made = kit([item({ price: "Free" }), item({ title: "Gone show", leftOut: "already started" }), item({ price: "Free" })]);
  expect(made.warnings).toEqual(["Gone show is left out: already started."]);
  expect(made.slides.map((slide) => slide.count)).toEqual([null, "1 of 2", "2 of 2", null]);
  expect(made.whatsapp + made.instagram + JSON.stringify(made.slides)).not.toContain("Gone show");
});

test("the warnings say what is wrong for posting", () => {
  expect(postKit(edition([item()], { state: "draft", over: true }), null).warnings).toEqual([
    "It is not published yet, so the address in the texts does not open.",
    "These days are over.",
    "No site address is set (SITE_URL), so the address in the texts is not whole. Put it in by hand.",
    "None of these is free. Aim for two when the week allows it.",
  ]);
  expect(kit([item({ price: "Free" }), item()]).warnings).toEqual(["Only one of these is free. Aim for two when the week allows it."]);
});

test("SITE_URL is an address or nothing", () => {
  expect(siteFromEnv({ SITE_URL: " https://site.example.test/ " })).toBe(SITE);
  for (const SITE_URL of [undefined, "", "site.example.test", "javascript:alert(1)"]) expect(siteFromEnv({ SITE_URL })).toBeNull();
});

test("the server gives the words of the event's page", () => {
  const db = memoryDb();
  const now = new Date("2026-10-08T12:00:00.000Z");
  const at = now.toISOString();
  const venueId = resolveVenueId(db, { name: "Test Hall", area: "jubilee-hills", nowIso: at });
  const put = (id: string, change: object) =>
    putEvent(db, {
      id,
      title: id,
      startsAt: "2026-10-10T13:30:00.000Z",
      venueId,
      venueName: "Test Hall",
      area: "jubilee-hills",
      at,
      ...change,
    });
  put("dear", { priceMin: 1250, organiser: "Paper Lantern" });
  put("free", { isFree: true });
  const { organiser_id } = db.query("SELECT organiser_id FROM event WHERE id = 'dear'").get() as { organiser_id: string };
  updateOrganiser(db, organiser_id, { instagram: "paper.lantern" }, at);
  const days = { firstDay: "2026-10-09", lastDay: "2026-10-11" };
  const { id } = createEditionAction(db, { kind: "weekly", title: "", ...days }, now);
  const items = ["dear", "free"].map((eventId) => ({ eventId, line: "A line" }));
  saveEditionAction(db, id, { title: "", intro: "", ...days, items }, now);
  const listed = listEditions(db, now, SITE);
  expect(listed.site).toBe(SITE);
  expect(Object.values(listed.colors).every((color) => /^#[0-9a-f]{6}$/.test(color))).toBe(true);
  expect(listed.editions[0]?.items).toMatchObject([
    { area: "Jubilee Hills", price: "₹1,250", instagram: "paper.lantern", timeKind: "timed" },
    { price: "Free", instagram: null },
  ]);
});

/** Every letter is half as wide as it is tall. */
const half = (text: string, size: number) => (text.length * size) / 2;
const fit = (text: string, box: { width: number; height: number }) => fitText(text, box, { max: 100, min: 40, lead: 1 }, half);

test("a title is as large as its box allows, in whole words", () => {
  expect(fit("Jazz night", { width: 500, height: 400 })).toEqual({ size: 100, lines: ["Jazz night"] });
  expect(fit("Jazz night", { width: 300, height: 400 })).toEqual({ size: 100, lines: ["Jazz", "night"] });
  expect(fit("Jazz night", { width: 200, height: 400 })).toEqual({ size: 80, lines: ["Jazz", "night"] });
});

test("the lines of a title are even, and no last line is one letter", () => {
  expect(fit("Lantern Paper Night 1", { width: 600, height: 300 })).toEqual({ size: 100, lines: ["Lantern", "Paper", "Night 1"] });
  // "Wonderful 1" is 550 wide at 100, so the size gives way.
  expect(fit("Wonderful 1", { width: 500, height: 400 })).toEqual({ size: 90, lines: ["Wonderful 1"] });
});

test("the end slide holds the address of the longest title whole", () => {
  const address = `turnout.example.in/picks/${"gathering-".repeat(6)}2`;
  const wide = (text: string, size: number) => text.length * size * 0.7;
  const { lines } = fitText(address, { width: 912, height: 240 }, { max: 56, min: 40, lead: 1.2 }, wide);
  expect(lines.join("")).toBe(address);
  expect(lines.slice(0, -1).every((line) => /[/-]$/.test(line))).toBe(true);
});

test("what fits at no size breaks a long word, an address after its slash, and ends in whole words", () => {
  expect(fit("a".repeat(15), { width: 200, height: 400 }).lines).toEqual(["a".repeat(10), "a".repeat(5)]);
  expect(fit("site.in/picks/weekend", { width: 280, height: 400 }).lines).toEqual(["site.in/picks/", "weekend"]);
  expect(fit("one two three four five", { width: 200, height: 40 }).lines).toEqual(["one two…"]);
});

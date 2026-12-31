/** What the operator posts about an edition of picks: the WhatsApp message, the Instagram caption and the words of each slide. Pure. */
import { editionTitle } from "@turnout/contract/editions";
import { formatIst, formatIstDate, startOfDayIst } from "../../../utils/time";
import type { Edition } from "../types";

type Item = Edition["items"][number];

/** Instagram's limit for a caption. */
export const CAPTION_MAX = 2200;
/** At least this many of the picks should be free (docs/product/go-to-market.md, 7.6). */
const FREE_AIM = 2;
/** The cover names this many picks and counts the rest. */
const COVER_TITLES = 5;
const HASHTAGS = "#Hyderabad #HyderabadEvents #ThingsToDoInHyderabad";

export interface Slide {
  /** "2 of 5", or null on the cover and the end. */
  count: string | null;
  title: string;
  /** The one fact that comes first. */
  lead: string;
  facts: string[];
  small: string;
  /** Titles, each on a line of its own. */
  list: string[];
  alt: string;
}

export interface PostKit {
  whatsapp: string;
  instagram: string;
  /** How many picks lost their line to the caption's limit, from the last one up. */
  linesDropped: number;
  slides: Slide[];
  warnings: string[];
}

const day = (date: string) => formatIstDate(startOfDayIst(date));
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
/**
 * Somebody's words without WhatsApp's marks for bold, italic, strike and code. A mark can carry a fact, so "7~9" stays a range and
 * "3*3" a product. An underscore inside a word or an @name is no mark to WhatsApp, and it stays.
 */
const unmarked = (text: string) =>
  oneLine(
    text
      .replace(/(?<=\d)( ?)\*\1(?=\d)/g, "$1x$1")
      .replace(/(?<=\s)~(?=\s)/g, "-")
      .replace(/(?<=[\p{L}\p{M}\p{N}])[*~`](?=[\p{L}\p{M}\p{N}])/gu, (mark) => ({ "~": "-", "`": "'" })[mark] ?? " ")
      .replace(/(?<!@[\w.]*)(?:(?<![\p{L}\p{M}\p{N}_])_+|_+(?![\p{L}\p{M}\p{N}_]))/gu, "")
      .replace(/[*~`]/g, ""),
  );
const present = (parts: (string | null)[]) => parts.filter((part): part is string => Boolean(part));

/** The words of the event's page on the site. */
const when = ({ startsAt, timeKind }: Item) => (timeKind === "date-only" ? formatIstDate(startsAt) : formatIst(startsAt));
const where = ({ venueName, area }: Item) => {
  const venue = venueName ? oneLine(venueName) : null;
  return present([venue, area && !venue?.includes(area) ? area : null]).join(", ") || null;
};

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

function caption(head: string, items: Item[], address: string, withLine: number): string {
  const picks = items.map((item, index) =>
    present([
      `${index + 1}. ${oneLine(item.title)}`,
      present([when(item), where(item), item.price]).join(" · "),
      item.instagram && `Host: @${item.instagram}`,
      index < withLine ? oneLine(item.line) : null,
    ]).join("\n"),
  );
  return [head, ...picks, `Links: ${address}`, HASHTAGS].join("\n\n");
}

function slidesOf(name: string, dates: string, items: Item[], address: string): Slide[] {
  const slide = (words: Omit<Slide, "alt">): Slide => ({
    ...words,
    alt: present([words.count, words.title, words.lead, ...words.facts, ...words.list, words.small])
      .map(sentence)
      .join(" "),
  });
  const titles = items.map((item) => oneLine(item.title));
  const rest = titles.length - COVER_TITLES;
  return [
    slide({
      count: null,
      title: name,
      lead: dates,
      facts: ["Hyderabad. Picked by hand."],
      small: "",
      list: rest > 0 ? [...titles.slice(0, COVER_TITLES), `and ${rest} more`] : titles,
    }),
    ...items.map((item, index) =>
      slide({
        count: `${index + 1} of ${items.length}`,
        title: oneLine(item.title),
        lead: when(item),
        facts: present([where(item), item.price]),
        small: oneLine(item.line),
        list: [],
      }),
    ),
    slide({
      count: null,
      title: "That is all of them.",
      lead: address.replace(/^https?:\/\//, ""),
      facts: ["The link for each one is on this page."],
      small: "Send it to someone who would come.",
      list: [],
    }),
  ];
}

function warningsOf(edition: Edition, items: Item[], site: string | null): string[] {
  const free = items.filter((item) => item.price === "Free").length;
  return [
    ...(edition.state === "draft" ? ["It is not published yet, so the address in the texts does not open."] : []),
    ...(edition.over ? ["These days are over."] : []),
    ...(site === null ? ["No site address is set (SITE_URL), so the address in the texts is not whole. Put it in by hand."] : []),
    ...edition.items.flatMap((item) => (item.leftOut === null ? [] : [`${item.title} is left out: ${item.leftOut}.`])),
    ...(free < FREE_AIM ? [`${free === 0 ? "None" : "Only one"} of these is free. Aim for two when the week allows it.`] : []),
  ];
}

/** From the edition as it is saved, and only the picks the site shows. */
export function postKit(edition: Edition, site: string | null): PostKit {
  const items = edition.items.filter((item) => item.leftOut === null);
  const name = editionTitle({ title: edition.title, first_day: edition.firstDay, last_day: edition.lastDay }, items.length);
  const dates = edition.firstDay === edition.lastDay ? day(edition.firstDay) : `${day(edition.firstDay)} to ${day(edition.lastDay)}`;
  const address = `${site ?? ""}/picks/${edition.slug}`;

  const whatsapp = [
    `*${unmarked(name)}*\n${dates}`,
    ...items.map((item, index) =>
      present([
        `${index + 1}. *${unmarked(item.title)}*`,
        present([when(item), item.price]).join(" · "),
        unmarked(where(item) ?? ""),
        unmarked(item.line),
      ]).join("\n"),
    ),
    address,
  ].join("\n\n");

  const head = `${sentence(oneLine(name))} Hyderabad, ${dates}.`;
  let withLine = items.length;
  while (withLine > 0 && caption(head, items, address, withLine).length > CAPTION_MAX) withLine -= 1;

  return {
    whatsapp,
    instagram: caption(head, items, address, withLine),
    linesDropped: items.length - withLine,
    slides: slidesOf(oneLine(name), dates, items, address),
    warnings: warningsOf(edition, items, site),
  };
}

export interface Fitted {
  size: number;
  lines: string[];
}

/** A word that is wider than a line on its own, in parts that fit: cut after a slash, or else a hyphen, if it has one, and never inside a letter. */
function broken(word: string, fits: (text: string) => boolean): string[] {
  const parts = [""];
  for (const { segment } of new Intl.Segmenter().segment(word)) {
    const last = parts.length - 1;
    const part = parts[last]!; // there is always one
    if (part === "" || fits(part + segment)) {
      parts[last] = part + segment;
      continue;
    }
    const cut = part.lastIndexOf("/") + 1 || part.lastIndexOf("-") + 1 || part.length;
    parts[last] = part.slice(0, cut);
    parts.push(part.slice(cut) + segment);
  }
  return parts;
}

function wrapped(words: string[], fits: (text: string) => boolean): string[] {
  const lines: string[] = [];
  for (const word of words) {
    const longer = lines.length > 0 ? `${lines.at(-1)} ${word}` : null;
    if (longer !== null && fits(longer)) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}

/** The same number of lines, with the widest one as narrow as it can be. */
function evened(words: string[], lines: string[], widthOf: (text: string) => number): string[] {
  const widest = Math.max(...lines.map(widthOf));
  const next = wrapped(words, (line) => widthOf(line) < widest);
  const better = next.length === lines.length && Math.max(...next.map(widthOf)) < widest;
  return better ? evened(words, next, widthOf) : lines;
}

/**
 * The largest size from `max` down to `min` at which the text fits its box in whole words, with its lines as even as they can be
 * and no last line of one or two letters. At `min` a word that is still too wide is broken, and lines that still do not fit end in "…". `lead` is a line's height over its size.
 */
export function fitText(
  text: string,
  box: { width: number; height: number },
  { max, min, lead }: { max: number; min: number; lead: number },
  widthOf: (text: string, size: number) => number,
): Fitted {
  for (let size = max; ; size -= 2) {
    const fits = (line: string) => widthOf(line, size) <= box.width;
    const last = size <= min;
    const words = text.split(" ").flatMap((word) => (last && !fits(word) ? broken(word, fits) : [word]));
    const lines = wrapped(words, fits);
    const room = Math.max(1, Math.floor(box.height / (size * lead)));
    if (lines.length <= room && (last || words.every(fits))) {
      const even = evened(words, lines, (line) => widthOf(line, size));
      if (last || even.length === 1 || even.at(-1)!.length > 2) return { size, lines: even }; // a text has at least one line
    }
    if (!last) continue;
    const kept = lines.slice(0, room);
    let end = kept[room - 1]!; // room is at least 1 and there are more lines than that
    while (end.includes(" ") && !fits(`${end}…`)) end = end.slice(0, end.lastIndexOf(" "));
    kept[room - 1] = `${end}…`;
    return { size, lines: kept };
  }
}

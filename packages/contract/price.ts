/** One ticket as the source prints it: its own name for it, and rupees. */
export interface TicketPrice {
  name: string;
  price: number;
  sold_out: boolean;
}

/** What stands in place of an amount: people pay different prices, the only price is for some people, or nothing is left. */
export const PRICES_DIFFER = "Prices differ";
export const SEE_TICKETS = "See tickets";
export const SOLD_OUT = "Sold out";

export interface TicketPrices {
  /** One price for any one person, a range any one person can choose from, or a price that depends on who you are. */
  kind: "one" | "range" | "who";
  /** Words for the headline where an amount would mislead, or null: then `forOne` is the headline. */
  words: string | null;
  /** The lowest amount that lets any one person in, whoever they are. Null when every ticket is for a couple or a group. */
  forOne: number | null;
  /** Anyone can go alone without paying. A free women's ticket is not that, with or without paid ones beside it. */
  isFree: boolean;
  /** Whether the tickets are worth listing: there are several, or the only one is sold out or not for everybody. */
  list: boolean;
}

type For = "anyone" | "women" | "men" | "some" | "group";

// All are matched in a name that is lower case with one space between words, so `\b` is the edge of a word.
/** Two or more. "Entry for 1" is one person's ticket. */
const SEVERAL = "(?:[2-9]|[1-9]\\d+|two|three|four|five|six|seven|eight|nine|ten)";
/** What a number counts when it does not count people: "Pack of 5 sessions", "Table for 7 30 pm". */
const NOT_PEOPLE =
  "(?! (?:(?:\\d\\d )?(?:am|pm)|days?|nights?|hours?|hrs?|weeks?|months?|shows?|sessions?|class(?:es)?|workshops?|games?|match(?:es)?|drinks?|beers?)\\b)";
/** "Day 2 guest pass": the number is the day's, not a count of guests. */
const NUMBERED = /* @__PURE__ */ new RegExp(
  `\\b(?:day|phase|level|category|cat|row|bay|zone|block|gate|tier|round|stage|section|wave|batch|slot|season) ${SEVERAL}\\b`,
  "g",
);
const GROUP = /* @__PURE__ */ new RegExp(
  `\\b(?:${[
    "couples?|pair|duo|trio",
    "(?:group|family|squad|gang) (?:of|pass|ticket|entry|pack|package|booking|offer|discount|deal)",
    `(?:pack|table|combo|bundle|set) (?:of|for) ${SEVERAL}${NOT_PEOPLE}`,
    `admits? ${SEVERAL}`,
    // A time, a date, a distance or an age can follow "for" too, so the number has to end the name or lead to what comes with it.
    `(?:entry|pass|ticket|access|admission) for ${SEVERAL}(?= (?:with|incl|including)\\b|$)`,
    `buy ${SEVERAL} (?:tickets?|pass(?:es)?|entr(?:y|ies)|get)`,
    `${SEVERAL} (?:pax|people|persons?|guests?|members?|friends?|seater)`,
  ].join("|")})\\b`,
);
const SOME =
  /\b(?:kids?|child|children|childrens|toddlers?|infants?|students?|senior citizens?|(?:under|below) (?:1?\d|2[01])(?! (?:km|k|mins?|minutes?|hrs?|hours?|am|pm)\b)|\d{1,2} (?:(?:years?|yrs?)(?: and| or)?|and|or) (?:below|under))\b/;
// "femle" is how one Hyderabad listing spells it.
const WOMEN = /\b(?:females?|femle|women|woman|womens|ladies|lady|girls?)\b/;
const MEN = /\b(?:males?|men|man|mens|gents?|gentlemen|gentleman|boys?)\b/;
const STAG = /\bstags?\b/;

function whoFor(name: string): For {
  const words = name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  if (GROUP.test(words.replace(NUMBERED, " "))) return "group";
  if (SOME.test(words)) return "some";
  const women = WOMEN.test(words);
  if (women !== MEN.test(words)) return women ? "women" : "men";
  // "Stag" alone is a man on his own; "Female stag" and "Male or female stag" have said who.
  return !women && STAG.test(words) ? "men" : "anyone";
}

/** What is on sale, or everything when nothing is. */
function onSale<T extends TicketPrice>(tickets: T[]): T[] {
  const left = tickets.filter((ticket) => !ticket.sold_out);
  return left.length > 0 ? left : tickets;
}

/**
 * What a source's tickets say about the price for one person. Only ticket names are read, never the event's title. Null with no
 * tickets: then the source gave one price and nothing more is known. What is sold out counts only when nothing else is left for
 * that person, so a sold-out men's ticket still stops the women's price from standing for everyone. An amount is a headline only
 * when a woman and a man going alone pay the same; a group's or a kid's ticket beside it is listed and changes nothing.
 */
export function ticketPrices(tickets: readonly TicketPrice[] | undefined): TicketPrices | null {
  if (!tickets || tickets.length === 0) return null;
  const all = tickets.map((ticket) => ({ ...ticket, who: whoFor(ticket.name) }));
  const list = all.length > 1 || all.some((ticket) => ticket.who !== "anyone" || ticket.sold_out);
  // An event with kids' or students' tickets only is for them, so theirs is its price.
  if (all.every((ticket) => ticket.who === "some")) for (const ticket of all) ticket.who = "anyone";
  const lowest = (who: For) => {
    const prices = onSale(all.filter((ticket) => ticket.who === "anyone" || ticket.who === who)).map((ticket) => ticket.price);
    return prices.length > 0 ? Math.min(...prices) : null;
  };
  const woman = lowest("women");
  const man = lowest("men");
  const alone = onSale(all.filter((ticket) => ticket.who !== "group" && ticket.who !== "some"));
  const forAll = woman !== null && woman === man;
  const kind = !forAll ? "who" : new Set(alone.map((ticket) => ticket.price)).size > 1 ? "range" : "one";
  const differ = new Set(all.map((ticket) => ticket.who)).size > 1 && new Set(all.map((ticket) => ticket.price)).size > 1;
  let words: string | null = null;
  if (all.every((ticket) => ticket.sold_out)) words = SOLD_OUT;
  else if (!forAll) words = differ ? PRICES_DIFFER : SEE_TICKETS;
  // Only a group's or a kid's ticket is left.
  else if (alone.every((ticket) => ticket.sold_out)) words = SEE_TICKETS;
  return {
    kind,
    words,
    // The dearer of the two: what lets in one person whoever they are.
    forOne: woman !== null && man !== null ? Math.max(woman, man) : (woman ?? man),
    isFree: woman === 0 && man === 0,
    list,
  };
}

/**
 * At most `max` tickets, in the order given. The cheapest for each kind of person always stays, or a cut men's ticket would make the
 * women's price everyone's again. Then come the ones on sale.
 */
export function keepTickets(tickets: readonly TicketPrice[], max: number): TicketPrice[] {
  if (tickets.length <= max) return [...tickets];
  const cheapest = new Map<For, TicketPrice>();
  for (const ticket of [...tickets].sort((a, b) => Number(a.sold_out) - Number(b.sold_out) || a.price - b.price)) {
    const who = whoFor(ticket.name);
    if (!cheapest.has(who)) cheapest.set(who, ticket);
  }
  const ranked = new Set([...cheapest.values(), ...tickets.filter((t) => !t.sold_out), ...tickets]);
  const kept = new Set([...ranked].slice(0, max));
  return tickets.filter((ticket) => kept.has(ticket));
}

/** One ticket as the source prints it: its own name for it, and rupees. */
export interface TicketPrice {
  name: string;
  price: number;
  sold_out: boolean;
}

/** What stands in place of an amount when the price depends on who you are. */
export const PRICES_DIFFER = "Prices differ";

export interface TicketPrices {
  /** One price for all, a range anyone can choose from, or prices that differ by who you are (gender, couple, group, kid). */
  kind: "one" | "range" | "who";
  /** The lowest amount that lets any one person in, whoever they are. Null when every ticket is for a couple or a group. */
  forOne: number | null;
  /** The lowest price on sale. Never a headline when `kind` is "who". */
  from: number;
  /** Anyone can go alone without paying. A free women's ticket next to paid ones is not that. */
  isFree: boolean;
  /** Whether the tickets are worth listing: there are several, or the only one is not for everybody. */
  list: boolean;
}

type For = "anyone" | "women" | "men" | "some" | "group";

// All are matched in a name that is lower case with one space between words, so `\b` is the edge of a word.
/** Two or more. "Entry for 1" is one person's ticket. */
const SEVERAL = "(?:[2-9]|[1-9]\\d+|two|three|four|five|six|seven|eight|nine|ten)";
const GROUP = /* @__PURE__ */ new RegExp(
  `\\b(?:${[
    "couples?|duo|trio",
    "(?:group|family|squad|gang) (?:of|pass|ticket|entry|pack|package|booking|offer|discount|deal)",
    `(?:pack|table) (?:of|for) ${SEVERAL}`,
    `admits? ${SEVERAL}`,
    `(?:entry|pass|ticket|access|admission) for ${SEVERAL}(?! (?:day|night|hour|hr|show|session|game|drink)s?\\b)`,
    `${SEVERAL} (?:pax|people|persons?|guests?|members?|friends?|seater)`,
  ].join("|")})\\b`,
);
const SOME = /\b(?:kids?|child|children|childrens|toddlers?|infants?|students?|senior citizens?)\b/;
// "femle" is how one Hyderabad listing spells it.
const WOMEN = /\b(?:females?|femle|women|woman|womens|ladies|lady|girls?)\b/;
const MEN = /\b(?:males?|men|man|mens|gents?|gentlemen|gentleman|boys?)\b/;
const STAG = /\bstags?\b/;

function whoFor(name: string): For {
  const words = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ");
  if (GROUP.test(words)) return "group";
  if (SOME.test(words)) return "some";
  const women = WOMEN.test(words);
  if (women !== MEN.test(words)) return women ? "women" : "men";
  // "Stag" alone is a man on his own; "Female stag" and "Male or female stag" have said who.
  return !women && STAG.test(words) ? "men" : "anyone";
}

/**
 * What a source's tickets say about the price for one person. Only ticket names are read, never the event's title. Null with no
 * tickets: then the source gave one price and nothing more is known. What is sold out counts only when nothing else is left for
 * that person, so a sold-out men's ticket still stops the women's price from standing for everyone.
 */
export function ticketPrices(tickets: readonly TicketPrice[] | undefined): TicketPrices | null {
  if (!tickets || tickets.length === 0) return null;
  const all = tickets.map((ticket) => ({ ...ticket, who: whoFor(ticket.name) }));
  const onSale = (some: typeof all) => {
    const left = some.filter((ticket) => !ticket.sold_out);
    return (left.length > 0 ? left : some).map((ticket) => ticket.price);
  };
  const lowest = (...who: For[]) => {
    const prices = onSale(all.filter((ticket) => who.includes(ticket.who)));
    return prices.length > 0 ? Math.min(...prices) : null;
  };
  const woman = lowest("anyone", "women");
  const man = lowest("anyone", "men");
  // The dearer of the two: what lets in one person whoever they are.
  const adult = woman !== null && man !== null ? Math.max(woman, man) : (woman ?? man);
  const whos = new Set(all.map((ticket) => ticket.who));
  const byWho = (woman !== null && man !== null && woman !== man) || whos.has("group") || (whos.has("some") && whos.size > 1);
  const same = new Set(all.map((ticket) => ticket.price)).size === 1;
  const left = onSale(all);
  const kind = byWho && !same ? "who" : new Set(left).size > 1 ? "range" : "one";
  const from = Math.min(...left);
  return {
    kind,
    forOne: adult ?? lowest("some"),
    from,
    isFree: kind === "who" ? woman === 0 && man === 0 : from === 0,
    list: all.length > 1 || !whos.has("anyone"),
  };
}

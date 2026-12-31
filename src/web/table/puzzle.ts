/**
 * The puzzle of the table game (DESIGN.md, A game for the table). Pure and deterministic: a table number and a round always give the
 * same puzzle, so four phones agree with nothing kept anywhere. `test/tablePuzzle.test.ts` proves the rules over every table.
 *
 * People are the items 0 to 3, seats 4 to 7 and things 8 to 11. There are 576 ways to give four people a seat and a thing each. Every
 * clue is the set of ways it allows, so what some clues leave open is the intersection of their sets.
 */
import { LINES, NAMES, QUESTIONS, SEATS, THEMES, type Theme } from "./world.js";

export type Round = 1 | 2 | 3;

/** `a` has `b`, or does not, or has `b` or `c`. */
interface Clue {
  kind: "is" | "not" | "or";
  a: number;
  b: number;
  c: number;
  ways: Uint32Array;
}

export interface Puzzle {
  theme: Theme;
  people: string[];
  seats: string[];
  things: string[];
  question: string;
  /** The index in `things` of the right one. */
  answer: number;
  /** Four cards of two facts. */
  cards: string[][];
  hint: string;
  word: string;
}

export const isTable = (table: number): boolean => Number.isInteger(table) && table >= 1000 && table <= 9999;

type Random = () => number;

/** Mulberry32, a small seeded generator. */
function randomFrom(seed: number): Random {
  let state = Math.imul(seed, 0x9e3779b1);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Takes one item out of `rest`, at random. */
function draw<T>(rest: T[], random: Random): T {
  const i = Math.floor(random() * rest.length);
  const item = rest[i]!; // callers stop when it is empty
  rest[i] = rest.at(-1)!;
  rest.pop();
  return item;
}

function shuffled<T>(items: readonly T[], random: Random): T[] {
  const rest = [...items];
  return items.map(() => draw(rest, random));
}

const FOUR = [0, 1, 2, 3];
const kindOf = (item: number): number => item >> 2;

const ORDERS = FOUR.flatMap((a) =>
  FOUR.flatMap((b) => FOUR.flatMap((c) => FOUR.map((d) => [a, b, c, d]).filter((order) => new Set(order).size === 4))),
);
/** For each way, the seat and the thing of each person. */
const WAYS = ORDERS.flatMap((seats) => ORDERS.map((things) => ({ seats, things })));
const WORDS = WAYS.length / 32;

const waysWhere = (allows: (way: (typeof WAYS)[number]) => boolean): Uint32Array => {
  const set = new Uint32Array(WORDS);
  WAYS.forEach((way, i) => {
    if (allows(way)) set[i >> 5]! |= 1 << (i & 31);
  });
  return set;
};

const paired = ({ seats, things }: (typeof WAYS)[number], a: number, b: number): boolean => {
  if (kindOf(a) === 0) return (kindOf(b) === 1 ? seats : things)[a] === b % 4;
  return things[seats.indexOf(a % 4)] === b % 4;
};

/** Every clue there is: about a person's seat, a person's thing, or the thing of whoever is in a seat. */
const CLUES: Clue[] = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((a) =>
  (kindOf(a) === 0 ? [4, 8] : [8]).flatMap((first) =>
    FOUR.flatMap((i): Clue[] => {
      const b = first + i;
      const others = FOUR.slice(i + 1).map((j) => first + j);
      return [
        { kind: "is", a, b, c: b, ways: waysWhere((way) => paired(way, a, b)) },
        { kind: "not", a, b, c: b, ways: waysWhere((way) => !paired(way, a, b)) },
        ...others.map((c): Clue => ({ kind: "or", a, b, c, ways: waysWhere((way) => paired(way, a, b) || paired(way, a, c)) })),
      ];
    }),
  ),
);
/** The clues that are true in each way. */
const TRUE_IN = WAYS.map((_, way) => CLUES.filter((clue) => ((clue.ways[way >> 5]! >>> (way & 31)) & 1) === 1));
/** The ways in which the person in seat `4 + s` has the thing `8 + t`. */
const HAS = FOUR.map((s) => FOUR.map((t) => CLUES.find((clue) => clue.kind === "is" && clue.a === 4 + s && clue.b === 8 + t)!.ways));

/** How many of each clue a round has. The first has the most plain facts, the last the most "did not" and "or". */
const MIX: Record<Round, Record<Clue["kind"], number>> = {
  1: { is: 4, not: 3, or: 1 },
  2: { is: 2, not: 3, or: 3 },
  3: { is: 1, not: 4, or: 3 },
};

/** Whether these facts leave more than one answer open for the seat: more than one thing that its person can still have. */
function isOpen(clues: readonly Clue[], seat: number): boolean {
  let count = 0;
  for (const has of HAS[seat]!) {
    for (let w = 0; w < WORDS; w++) {
      let left = has[w]!;
      for (const clue of clues) left &= clue.ways[w]!;
      if (left === 0) continue;
      if (count === 1) return true;
      count++;
      break;
    }
  }
  return false;
}

/** Whether `a` and `b` together already say all that `c` does. */
function implies(a: Clue, b: Clue, c: Clue): boolean {
  for (let w = 0; w < WORDS; w++) if ((a.ways[w]! & b.ways[w]! & ~c.ways[w]!) !== 0) return false;
  return true;
}

/** Whether any fact would say only what one or two others say, once `added` is with them. It would be half a card wasted. */
function isWaste(clues: readonly Clue[], added: Clue): boolean {
  for (const a of clues) {
    for (const b of clues) if (implies(a, b, added) || (a !== b && implies(a, added, b))) return true;
    if (implies(added, added, a)) return true;
  }
  return false;
}

/** All 105 ways to deal eight facts as four cards of two. */
function deals(left: readonly number[]): number[][][] {
  if (left.length === 0) return [[]];
  const [first, ...rest] = left as [number, ...number[]];
  return rest.flatMap((second) => deals(rest.filter((i) => i !== second)).map((deal) => [[first, second], ...deal]));
}
const DEALS = deals([0, 1, 2, 3, 4, 5, 6, 7]);

interface Step {
  item: number;
  /** 0 a person, 1 a seat, 2 a thing: what only one is left of. */
  kind: number;
  found: number;
}

/**
 * Solves the way a person does on paper: write down each fact, cross out what it rules out, fill in a line with one left, and give
 * whoever sits in a seat all that is known of that seat. It never guesses. `without` are lines it may not fill in, to see if the answer needs them.
 */
function solve(clues: readonly Clue[], without: readonly Step[] = []): { steps: Step[]; thingAt: (seat: number) => number | null } {
  const can = new Array<number>(12).fill(0xfff);
  const known = new Array<number>(12).fill(0);
  const line = (item: number, kind: number) => can[item]! & (0xf << (kind * 4));
  const cross = (a: number, b: number) => {
    can[a]! &= ~(1 << b);
    can[b]! &= ~(1 << a);
  };
  const fill = (a: number, b: number) => {
    known[a]! |= 1 << b;
    known[b]! |= 1 << a;
    for (const i of FOUR) {
      if (kindOf(b) * 4 + i !== b) cross(a, kindOf(b) * 4 + i);
      if (kindOf(a) * 4 + i !== a) cross(b, kindOf(a) * 4 + i);
    }
  };
  for (const { kind, a, b, c } of clues) {
    if (kind === "is") fill(a, b);
    else if (kind === "not") cross(a, b);
    else for (const i of FOUR) if (![b, c].includes(kindOf(b) * 4 + i)) cross(a, kindOf(b) * 4 + i);
  }
  const isSkipped = (a: number, b: number) => without.some(({ item, found }) => (a === item && b === found) || (b === item && a === found));
  const steps: Step[] = [];
  for (let changed = true; changed; ) {
    changed = false;
    for (let a = 0; a < 12; a++) {
      for (const kind of [0, 1, 2]) {
        if (kind === kindOf(a) || known[a]! & (0xf << (kind * 4))) continue;
        const left = line(a, kind);
        if ((left & (left - 1)) !== 0) continue;
        const b = 31 - Math.clz32(left);
        if (isSkipped(a, b)) continue;
        steps.push({ item: a, kind, found: b });
        fill(a, b);
        changed = true;
      }
    }
    for (let a = 0; a < 12; a++) {
      for (let b = a + 1; b < 12; b++) {
        if (!(known[a]! & (1 << b))) continue;
        const kind = 3 - kindOf(a) - kindOf(b);
        for (const i of FOUR) {
          const third = kind * 4 + i;
          const [toA, toB] = [(can[a]! >> third) & 1, (can[b]! >> third) & 1];
          if (toA === toB) continue;
          cross(toA ? a : b, third);
          changed = true;
        }
      }
    }
  }
  const thingAt = (seat: number) => {
    const found = known[4 + seat]! >> 8;
    return found === 0 ? null : 31 - Math.clz32(found);
  };
  return { steps, thingAt };
}

interface Draft {
  cards: Clue[][];
  answer: number;
  /** The first line to fill in on the way to the answer. */
  start: Step;
}

/** One try at eight facts for the question about `seat`. Null when they break a rule. */
function draft(round: Round, seat: number, random: Random): Draft | null {
  const way = Math.floor(random() * WAYS.length);
  const answer = WAYS[way]!.things[WAYS[way]!.seats.indexOf(seat)]!;
  const left = { ...MIX[round] };
  const clues: Clue[] = [];
  const rest = [...TRUE_IN[way]!];
  while (clues.length < 8 && rest.length > 0) {
    const clue = draw(rest, random);
    if (left[clue.kind] === 0) continue;
    if (clue.kind === "is" && clue.a === 4 + seat) continue;
    if (isWaste(clues, clue)) continue;
    left[clue.kind]--;
    clues.push(clue);
  }
  if (clues.length < 8 || isOpen(clues, seat)) return null;
  const known = new Map<number, boolean>();
  /** These two are about different people or seats, the table is stuck without them, and they are not enough on their own. */
  const isCard = ([i, j]: number[]) => {
    const key = i! * 8 + j!;
    let good = known.get(key);
    if (good === undefined) {
      const [one, two] = [clues[i!]!, clues[j!]!];
      const others = clues.filter((_, k) => k !== i && k !== j);
      good = one.a !== two.a && isOpen(others, seat) && isOpen([one, two], seat);
      known.set(key, good);
    }
    return good;
  };
  const from = Math.floor(random() * DEALS.length);
  const deal = [...DEALS.slice(from), ...DEALS.slice(0, from)].find((cards) => cards.every(isCard));
  if (!deal) return null;
  const { steps, thingAt } = solve(clues);
  if (thingAt(seat) !== answer) return null;
  // Leaves out every line the answer can do without, the last ones first, so what is left is one way through and no more.
  const spare: Step[] = [];
  for (const step of [...steps].reverse()) if (solve(clues, [...spare, step]).thingAt(seat) !== null) spare.push(step);
  const start = solve(clues, spare).steps[0];
  if (!start || start.item === 4 + seat || start.found === 4 + seat) return null;
  return { cards: shuffled(deal, random).map((card) => card.map((i) => clues[i]!)), answer, start };
}

/** The four regulars, the same ones in all three rounds. */
function regulars(table: number): string[] {
  const random = randomFrom(table * 10);
  const groups = shuffled(NAMES, random);
  return shuffled(
    groups.map((group, i) => shuffled(i < 2 ? group.women : group.men, random)[0]!),
    random,
  );
}

export function puzzle(table: number, round: Round): Puzzle {
  const random = randomFrom(table * 10 + round);
  const theme = THEMES[round - 1]!;
  const people = regulars(table);
  const things = shuffled(theme.things, random).slice(0, 4);
  const seat = Math.floor(random() * 4);
  let found: Draft | null = null;
  while (!found) found = draft(round, seat, random);

  const at = (item: number) => SEATS[item - 4]!.at;
  const thing = (item: number) => things[item - 8]!;
  const words = ({ kind, a, b, c }: Clue): string => {
    const who = a < 4 ? people[a]! : `The person ${at(a)}`;
    const about = b < 8 ? { did: "sat", didNot: "did not sit", say: at } : { did: theme.did, didNot: theme.didNot, say: thing };
    if (kind === "not") return `${who} ${about.didNot} ${about.say(b)}.`;
    return `${who} ${about.did} ${about.say(b)}${kind === "or" ? ` or ${about.say(c)}` : ""}.`;
  };
  const { item, kind } = found.start;
  const subject = item < 4 ? people[item]! : `the person ${item < 8 ? at(item) : `who ${theme.did} ${thing(item)}`}`;
  const what = ["person", "seat", theme.thing][kind]!;
  return {
    theme,
    people,
    seats: SEATS.map((s) => s.name),
    things,
    question: theme.ask(SEATS[seat]!.at),
    answer: found.answer,
    cards: found.cards.map((card) => card.map(words)),
    hint: `Start with ${subject}. Put all your facts together, and only one ${what} is left.`,
    word: lineOf(table)[round - 1]!,
  };
}

export const lineOf = (table: number): [string, string, string] => LINES[Math.floor(randomFrom(table * 10 + 4)() * LINES.length)]!;

/** The question of one card at the end. The four of a table differ. */
export const talkOf = (table: number, card: number): string => shuffled(QUESTIONS, randomFrom(table * 10 + 5))[card - 1]!;

import { expect, test } from "bun:test";
import { lineOf, type Puzzle, puzzle, type Round, talkOf } from "../src/web/table/puzzle.js";
import { LINES, NAMES, QUESTIONS } from "../src/web/table/world.js";

/**
 * The rules of the table game over every table. Nothing here comes from the module but its words: a fact is read as a person reads it,
 * and checked against all 576 ways to give four people a seat and a thing.
 */
const FOUR = [0, 1, 2, 3];
const ORDERS = FOUR.flatMap((a) => FOUR.flatMap((b) => FOUR.flatMap((c) => FOUR.map((d) => [a, b, c, d])))).filter(
  (order) => new Set(order).size === 4,
);
/** One way: for each person, seat and thing (0 to 3, 4 to 7, 8 to 11) which person it belongs to. */
const WAYS = ORDERS.flatMap((seats) => ORDERS.map((things) => [...FOUR, ...seats, ...things]));
const SEATS = ["at the window", "at the counter", "on the sofa", "by the door"];

type Fact = { kind: "is" | "not" | "or"; subject: number; objects: number[] };

const FACT =
  /^(?:The person (at the window|at the counter|on the sofa|by the door)|([A-Z][a-z]+)) (did not )?(sat|sit|had|have|came|come) (.+)\.$/;

function read(text: string, { people, things }: Puzzle): Fact {
  const match = FACT.exec(text);
  if (!match) throw new Error(`Not a fact: ${text}`);
  const [, seat, name, not, verb, rest] = match;
  const subject = seat ? 4 + SEATS.indexOf(seat) : people.indexOf(name!);
  const [list, first] = verb!.startsWith("s") ? [SEATS, 4] : [things, 8];
  const objects = rest!.split(" or ").map((object) => first + list.indexOf(object));
  if (subject < 0 || objects.some((object) => object < first)) throw new Error(`Names nothing on the list: ${text}`);
  // "did not sit", "sat": the verb agrees with the not.
  if (Boolean(not) !== /^(sit|have|come)$/.test(verb!)) throw new Error(`Reads badly: ${text}`);
  return { kind: not ? "not" : objects.length > 1 ? "or" : "is", subject, objects };
}

const sets = new Map<string, Uint8Array>();
/** Which of the ways a fact allows. */
function allows({ kind, subject, objects }: Fact): Uint8Array {
  const key = `${kind}${subject},${objects}`;
  let set = sets.get(key);
  if (!set) {
    set = Uint8Array.from(WAYS, (way) => Number(objects.some((object) => way[object] === way[subject]) !== (kind === "not")));
    sets.set(key, set);
  }
  return set;
}

/** What the person in the seat can have in the ways that all these sets allow, as bits. */
function open(facts: Uint8Array[], seat: number): number {
  let bits = 0;
  for (let i = 0; i < WAYS.length; i++) if (facts.every((set) => set[i])) bits |= 1 << WAYS[i]!.indexOf(WAYS[i]![4 + seat]!, 8);
  return bits >> 8;
}
const count = (bits: number) => FOUR.filter((i) => bits & (1 << i)).length;

/** Cross out and fill in, on a grid of three squares, with no guess. Null when that does not reach the answer. */
function onPaper(facts: Fact[], seat: number): number | null {
  const no = Array.from({ length: 12 }, () => new Array<boolean>(12).fill(false));
  const kind = (item: number) => Math.floor(item / 4);
  const row = (k: number) => FOUR.map((i) => k * 4 + i);
  const cross = (a: number, b: number) => {
    const isNew = !no[a]![b];
    no[a]![b] = no[b]![a] = true;
    return isNew;
  };
  for (const fact of facts) {
    const group = row(kind(fact.objects[0]!));
    for (const object of group) if (fact.objects.includes(object) === (fact.kind === "not")) cross(fact.subject, object);
  }
  for (let again = true; again; ) {
    again = false;
    for (let a = 0; a < 12; a++) {
      for (const k of [0, 1, 2]) {
        if (k === kind(a)) continue;
        const left = row(k).filter((b) => !no[a]![b]);
        if (left.length !== 1) continue;
        const b = left[0]!;
        // a and b are the same person: nobody else is b, and what one is not, the other is not.
        for (const other of row(kind(a))) if (other !== a && cross(other, b)) again = true;
        for (const third of row(3 - kind(a) - k)) if (no[a]![third] !== no[b]![third]) again = cross(a, third) || cross(b, third) || again;
      }
    }
  }
  const left = row(2).filter((thing) => !no[4 + seat]![thing]);
  return left.length === 1 ? left[0]! - 8 : null;
}

const KINDS = { 1: [4, 3, 1], 2: [2, 3, 3], 3: [1, 4, 3] } as const;
const HINT = /^Start with (?:the person )?(?:who (?:had|came) )?(.+)\. Put all your facts together, and only one (.+) is left\.$/;

function check(table: number, round: Round) {
  const puzzled = puzzle(table, round);
  const { people, things, cards, question, answer, theme } = puzzled;
  const seat = SEATS.findIndex((at) => question.includes(` ${at} `));
  if (new Set(people).size !== 4 || new Set(things).size !== 4 || seat < 0) throw new Error("The world is not whole");
  if (cards.length !== 4 || cards.some((card) => card.length !== 2)) throw new Error("Not four cards of two facts");
  const facts = cards.map((card) => card.map((text) => read(text, puzzled)));
  const all = facts.flat();
  const deck = facts.map((card) => card.map(allows));
  const flat = deck.flat();
  if (open(flat, seat) !== 1 << answer) throw new Error("The eight facts do not leave exactly the answer");
  for (const card of deck) {
    if (count(open(deck.filter((other) => other !== card).flat(), seat)) < 2) throw new Error("Three cards are enough");
    if (count(open(card, seat)) < 2) throw new Error("One card is enough");
  }
  for (const a of flat) {
    for (const b of flat) if (a !== b && a.every((allowed, i) => !allowed || b[i])) throw new Error("One fact says what another says");
  }
  if (new Set(flat).size !== 8) throw new Error("The same fact twice");
  if (facts.some(([one, two]) => one!.subject === two!.subject)) throw new Error("A card speaks of one person twice");
  if (onPaper(all, seat) !== answer) throw new Error("It cannot be solved on paper without a guess");
  const kinds = (["is", "not", "or"] as const).map((kind) => all.filter((fact) => fact.kind === kind).length);
  if (kinds.join() !== KINDS[round].join()) throw new Error(`Wrong mix: ${kinds}`);

  const [, subject, what] = HINT.exec(puzzled.hint) ?? [];
  const items = [...people, ...SEATS, ...things];
  const item = items.indexOf(subject!);
  const kind = ["person", "seat", theme.thing].indexOf(what!);
  if (item < 0 || kind < 0) throw new Error(`No such hint: ${puzzled.hint}`);
  const found = new Set(WAYS.filter((_, i) => flat.every((set) => set[i])).map((way) => way.indexOf(way[item]!, kind * 4)));
  if (found.size !== 1) throw new Error("The hint is not true");
  if ([item, ...found].includes(4 + seat) && [item, ...found].includes(8 + answer)) throw new Error("The hint is the answer");
}

for (const round of [1, 2, 3] as const)
  test(`round ${round}: every table keeps the rules`, () => {
    for (let table = 1000; table <= 9999; table++) {
      try {
        check(table, round);
      } catch (error) {
        throw new Error(`Table ${table}, round ${round}: ${(error as Error).message}`);
      }
    }
  }, 30_000);

test("a number gives the same puzzle for good: changing the words or the order would split a table that is playing", () => {
  const { cards, question, things, answer } = puzzle(4827, 1);
  expect({ cards, question, answer: things[answer] }).toMatchInlineSnapshot(`
    {
      "answer": "filter coffee",
      "cards": [
        [
          "Jatin had badam milk.",
          "Zoya sat at the window.",
        ],
        [
          "Thomas had coconut water or badam milk.",
          "Jatin did not sit at the counter.",
        ],
        [
          "The person by the door did not have Irani chai.",
          "Sravani had filter coffee.",
        ],
        [
          "The person by the door did not have coconut water.",
          "Thomas sat on the sofa.",
        ],
      ],
      "question": "What did the person at the counter drink?",
    }
  `);
  expect(puzzle(4827, 1)).toEqual(puzzle(4827, 1));
});

test("the four questions of a table differ, and every line and question comes up", () => {
  const lines = new Set<string>();
  const talks = new Set<string>();
  for (let table = 1000; table <= 9999; table++) {
    lines.add(lineOf(table).join(" "));
    const four = [1, 2, 3, 4].map((card) => talkOf(table, card));
    expect(new Set(four).size).toBe(4);
    for (const talk of four) talks.add(talk);
  }
  expect(lines.size).toBe(LINES.length);
  expect(talks.size).toBe(QUESTIONS.length);
  expect(NAMES.flatMap((group) => [...group.women, ...group.men])).toHaveLength(24);
});

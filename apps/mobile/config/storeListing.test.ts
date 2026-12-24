import fs from "node:fs";
import path from "node:path";

const STORE = path.resolve(__dirname, "../store");
const LISTING = path.join(STORE, "listing/en-IN");
const APP_STORE = path.join(STORE, "app-store");
const DATA_MAP = path.resolve(__dirname, "../../../docs/technical/data-map.md");

function read(file: string): string {
  return fs.readFileSync(file, "utf8");
}

/** A listing field as the store keeps it: no trailing newline. */
function field(dir: string, name: string): string {
  return read(path.join(dir, name)).replace(/\n$/, "");
}

/** The same patterns as the in-app copy test: the product does not check ID, age or identity, so it never says so. */
const BANNED: [RegExp, string][] = [
  [/\bverified\b/i, "verified"],
  [/\bID[- ]check(ed)?\b/i, "ID check"],
  [/\bKYC\b/, "KYC"],
  [/\bsafe(ty)?\b/i, "safe"],
  [/\bscreened\b/i, "screened"],
  [/\bno strangers\b/i, "no strangers"],
  // Messaging rule 7.1 in docs/product/go-to-market.md: sell the plan, never the ache.
  [/\blonely\b|\bno friends\b|\bnobody to go with\b/i, "loneliness copy"],
];

/** Play's limits for the title, the short description and the full description. */
const PLAY_LIMITS = { "title.txt": 30, "short-description.txt": 80, "full-description.txt": 4000 };
/** App Store Connect's limits for the name, subtitle, promotional text, description and keywords. */
const APP_STORE_LIMITS = {
  "name.txt": 30,
  "subtitle.txt": 30,
  "promotional-text.txt": 170,
  "description.txt": 4000,
  "keywords.txt": 100,
};

for (const [store, dir, limits] of [
  ["Play listing text", LISTING, PLAY_LIMITS],
  ["App Store listing text", APP_STORE, APP_STORE_LIMITS],
] as const) {
  describe(store, () => {
    for (const [name, limit] of Object.entries(limits)) {
      it(`${name} is present and within ${limit} characters`, () => {
        const text = field(dir, name);
        expect(text.trim().length).toBeGreaterThan(0);
        expect([...text].length).toBeLessThanOrEqual(limit);
      });
    }

    it("makes no claim of verification, ID checks or safety, and sells no loneliness", () => {
      for (const name of Object.keys(limits)) {
        const text = field(dir, name);
        for (const [pattern, label] of BANNED) {
          expect({ name, label, found: pattern.test(text) }).toEqual({ name, label, found: false });
        }
      }
    });

    it("has no em dashes and no emoji", () => {
      for (const name of Object.keys(limits)) {
        const text = field(dir, name);
        expect(text).not.toMatch(/—/);
        expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
      }
    });
  });
}

describe("App Store keywords", () => {
  const keywords = field(APP_STORE, "keywords.txt").split(",");
  const nameWords = new Set(field(APP_STORE, "name.txt").toLowerCase().split(/\W+/));

  it("are comma-separated with no spaces around the commas and no empty or repeated entry", () => {
    for (const keyword of keywords) expect(keyword).toMatch(/^\S(.*\S)?$/);
    expect(new Set(keywords).size).toBe(keywords.length);
  });

  it("do not repeat a word of the app name, which Apple already indexes", () => {
    expect(keywords.filter((keyword) => nameWords.has(keyword.toLowerCase()))).toEqual([]);
  });
});

/** The tables in docs/technical/data-map.md and their column names, from the `### \`table\`` headings and `| \`table.column\` |` rows. */
function dataMapColumns(): Map<string, Set<string>> {
  const tables = new Map<string, Set<string>>();
  for (const line of read(DATA_MAP).split("\n")) {
    const heading = /^### `([a-z_]+)`/.exec(line);
    if (heading?.[1]) tables.set(heading[1], new Set());
    const row = /^\| `([a-z_]+)\.([a-z_]+)` \|/.exec(line);
    if (row?.[1] && row[2]) tables.get(row[1])?.add(row[2]);
  }
  return tables;
}

/** The `table.column` names a store form cites. A backticked file name such as `permissions.md` is not a column. */
function citedColumns(file: string, tables: Map<string, Set<string>>): { table: string; column: string }[] {
  return [...read(file).matchAll(/`([a-z_]+)\.([a-z_]+)`/g)]
    .map((match) => ({ table: match[1] ?? "", column: match[2] ?? "" }))
    .filter(({ table }) => tables.has(table));
}

/** The columns that hold what both forms say is collected. */
const REQUIRED_CITATIONS = [
  "member_private.phone",
  "otp_challenge.phone_hash",
  "ban.phone_hash",
  "member_private.first_name",
  "event_save.event_id",
  "follow.organiser_id",
  "outbound_click.member_id",
  "outbound_click.anon_id",
  "booking_answer.is_booked",
  "attendance.event_id",
  "review.body",
  "going_alone.tell_host",
  "device.expo_token",
  "consent_record.given_at",
];

for (const [form, file] of [
  ["Play Data safety answers", path.join(STORE, "data-safety.md")],
  ["App Store privacy labels", path.join(APP_STORE, "privacy-labels.md")],
] as const) {
  describe(form, () => {
    const tables = dataMapColumns();
    const cited = citedColumns(file, tables);

    it("reads the data map", () => {
      expect(tables.size).toBeGreaterThan(10);
    });

    it("cites the data map line by line", () => {
      expect(cited.length).toBeGreaterThan(20);
    });

    it("cites only columns that exist in docs/technical/data-map.md", () => {
      expect(cited.filter(({ table, column }) => !tables.get(table)?.has(column))).toEqual([]);
    });

    it("cites the columns that hold what the form says is collected", () => {
      const names = new Set(cited.map(({ table, column }) => `${table}.${column}`));
      expect(REQUIRED_CITATIONS.filter((required) => !names.has(required))).toEqual([]);
    });
  });
}

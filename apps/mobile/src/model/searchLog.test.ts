import type { SearchLog } from "@turnout/contract/app/stats";
import { countSearch, searchText } from "./searchLog";

let made = 0;
const newId = () => `id-${++made}`;
beforeEach(() => {
  made = 0;
});

/** Counts each text in turn, as if its results had settled. */
function run(...texts: string[]) {
  let current: SearchLog | null = null;
  return texts.map((text) => {
    const { search, ended } = countSearch(current, { text, results: text.length }, newId);
    current = search;
    return `${search.id} ${search.text}${ended ? `, ended ${ended.text}` : ""}`;
  });
}

it("reads what was typed without stray spaces", () => {
  expect(searchText("  open   mic ")).toBe("open mic");
  expect(searchText("   ")).toBe("");
});

it("keeps the id while the text grows or shrinks, whatever the case", () => {
  expect(run("tre", "Trekking", "trek", "trek near kphb")).toEqual(["id-1 tre", "id-1 Trekking", "id-1 trek", "id-1 trek near kphb"]);
});

it("starts another search for another text, and says which one ended", () => {
  expect(run("jazz", "jam", "badmntn", "badminton")).toEqual([
    "id-1 jazz",
    "id-2 jam, ended jazz",
    "id-3 badmntn, ended jam",
    "id-4 badminton, ended badmntn",
  ]);
});

it("starts another search for the same text once the last one is over", () => {
  const first = countSearch(null, { text: "jazz", results: 3 }, newId).search;
  expect(countSearch(null, { text: "jazz", results: 3 }, newId).search.id).not.toBe(first.id);
});

it("keeps the event that was opened while the person types on, and takes a newer one", () => {
  const opened = countSearch(null, { text: "jazz", results: 3 }, newId, "e1").search;
  expect(opened).toEqual({ id: "id-1", text: "jazz", results: 3, openedEventId: "e1" });
  const typedOn = countSearch(opened, { text: "jazz night", results: 1 }, newId).search;
  expect(typedOn).toEqual({ id: "id-1", text: "jazz night", results: 1, openedEventId: "e1" });
  expect(countSearch(typedOn, { text: "jazz night", results: 1 }, newId, "e2").search.openedEventId).toBe("e2");
  // Another search does not take it along.
  expect(countSearch(typedOn, { text: "yoga", results: 1 }, newId).search.openedEventId).toBeNull();
});

it("gives the same object back when there is nothing new to count", () => {
  const { search } = countSearch(null, { text: "jazz", results: 3 }, newId);
  expect(countSearch(search, { text: "jazz", results: 3 }, newId)).toEqual({ search, ended: null });
  expect(countSearch(search, { text: "jazz", results: 3 }, newId).search).toBe(search);
  expect(countSearch(search, { text: "jazz", results: 4 }, newId).search).not.toBe(search);
});

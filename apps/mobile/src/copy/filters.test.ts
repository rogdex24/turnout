import { ANYTHING, type HomeFilters, THIS_WEEKEND, WEST } from "@/model/homeFilters";
import { fieldWords, kindWords, whenWords, whereWords } from "./filters";

const line = (filters: Partial<HomeFilters>) => {
  const all = { ...THIS_WEEKEND, ...filters };
  return `${whenWords(all)}, ${whereWords(all)}`;
};

it.each<[string, Partial<HomeFilters>]>([
  ["This weekend, anywhere", {}],
  ["Tonight, near you", { when: "today", part: "evening", near: { lat: 1, lng: 2, exact: true } }],
  ["This morning, anywhere", { when: "today", part: "morning" }],
  ["Tomorrow evening, in Kondapur", { when: "tomorrow", part: "evening", areas: ["kondapur"] }],
  ["Next 7 days, evenings, in Kondapur and LB Nagar", { when: "week", part: "evening", areas: ["kondapur", "lb-nagar"] }],
  ["Sat 7 Nov afternoon, in 3 areas", { when: "2026-11-07", part: "afternoon", areas: ["uppal", "alwal", "kondapur"] }],
  ["Sankranti break, anywhere", { when: "sankranti-2027" }],
  ["Sankranti break, evenings, in Kondapur", { when: "sankranti-2027", part: "evening", areas: ["kondapur"] }],
  ["Any date, around Kondapur and Gachibowli", { when: "any", areas: [...WEST].reverse() }],
])("%s", (words, filters) => {
  expect(line(filters)).toBe(words);
});

it("names a kind by the category or the activity", () => {
  expect(kindWords({ kinds: ["sports", "board-games", "food"] })).toBe("Sport and games, Board games and Food");
});

it("names one field as the sheet does", () => {
  expect(fieldWords({ ...ANYTHING, areas: ["kondapur"] }, "where")).toBe("Kondapur");
  expect(fieldWords({ ...ANYTHING, areas: WEST }, "where")).toBe("Around Kondapur and Gachibowli");
  expect(fieldWords({ ...ANYTHING, price: "low" }, "price")).toBe("Up to ₹500");
});

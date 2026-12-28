import type { Place } from "@turnout/contract/places";
import { inOrder, placeKindLine, placeOrder } from "./places";

const place = (slug: string, lat: number) => ({ slug, lat, lng: 78.4 }) as Place;
const A = place("a", 17.4);
const B = place("b", 17.5);
const C = place("c", 17.45);

it("puts the nearest first, and keeps the server's order without a place to measure from", () => {
  expect(placeOrder([A, B, C], { lat: 17.51, lng: 78.4 })).toEqual(["b", "c", "a"]);
  expect(placeOrder([A, B, C], null)).toEqual(["a", "b", "c"]);
});

it("keeps an order that was set: a new place goes last and one that is gone leaves no gap", () => {
  expect(inOrder([C, A, B], ["b", "gone", "a"]).map(({ slug }) => slug)).toEqual(["b", "a", "c"]);
});

it("names the kind and the area, and no area the source did not give", () => {
  expect(placeKindLine({ kind: "water", area: "banjara-hills" })).toBe("By the water, Banjara Hills");
  expect(placeKindLine({ kind: "quiet", area: "other" })).toBe("Quiet spot");
});

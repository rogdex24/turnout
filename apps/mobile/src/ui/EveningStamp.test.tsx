import { render, screen } from "@testing-library/react-native";
import { arc, EveningStamp, tiltOf } from "./EveningStamp";

const HIDDEN = { includeHiddenElements: true };
const stamp = (over: object) => (
  <EveningStamp fresh={false} eventId="ev-1" category="music" area="lb-nagar" day="2026-10-17" testID="stamp" {...over} />
);

it("stands the letters evenly on both sides of the top, inside the upper half for the longest area", () => {
  const letters = arc("Financial District");
  expect(letters.map(({ letter }) => letter).join("")).toBe("FINANCIAL DISTRICT");
  expect(Math.abs((letters[0]?.at ?? 0) + (letters.at(-1)?.at ?? 0))).toBeLessThan(2);
  expect(Math.max(...letters.map(({ at }) => Math.abs(at)))).toBeLessThan(100);
});

it("leans the same way every time, by 8 degrees at most", () => {
  const leans = Array.from({ length: 50 }, (_, i) => tiltOf(`event-${i}`));
  expect(leans).toEqual(Array.from({ length: 50 }, (_, i) => tiltOf(`event-${i}`)));
  expect(Math.min(...leans)).toBeGreaterThanOrEqual(-8);
  expect(Math.max(...leans)).toBeLessThanOrEqual(8);
  expect(new Set(leans).size).toBeGreaterThan(5);
});

it("says the city when the area is not known, and never the word other", async () => {
  await render(stamp({ area: "other", category: "other" }));
  expect(screen.getByTestId("stamp", HIDDEN)).toHaveTextContent("HYDERABAD17 Oct");
  await screen.rerender(stamp({}));
  expect(screen.getByTestId("stamp", HIDDEN)).toHaveTextContent("LB NAGAR17 Oct");
});

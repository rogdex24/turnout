import { fitName } from "./fitName";

const box = { width: 200, height: 120 };

test("a short name takes the most it may", () => {
  expect(fitName("Mo", box, 80)).toBe(80);
  expect(fitName("", box, 80)).toBe(80);
});

test("a longer name shrinks to the width, and two words take two lines before they get small", () => {
  const one = fitName("Venkatasubrahmanyam", box, 80);
  expect(one).toBeLessThan(25);
  expect(fitName("Venkata Subrahmanyam", box, 80)).toBeGreaterThan(one);
});

test("wide letters count as wide", () => {
  expect(fitName("Mawmaw", box, 80)).toBeLessThan(fitName("Kieran", box, 80));
});

test("the longest name the form takes still gets a readable size, broken inside the word if it must be", () => {
  expect(fitName("m".repeat(40), box, 80)).toBe(14);
});

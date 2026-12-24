import { asciiDigits, digitsOnly } from "./phone";

test("digits of any script become ASCII, and the rest goes", () => {
  expect(asciiDigits("٣ ۴ ０ x")).toBe("3 4 0 x");
  expect(digitsOnly("+१२ (3) ౪-5 x")).toBe("12345");
});

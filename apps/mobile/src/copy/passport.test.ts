import { passport } from "./passport";

it("leaves out a count of one or none", () => {
  expect(passport.summary({ evenings: 12, kinds: 10, areas: 11 })).toBe("12 evenings, 10 kinds, 11 parts of the city");
  expect(passport.summary({ evenings: 5, kinds: 1, areas: 4 })).toBe("5 evenings, 4 parts of the city");
  expect(passport.summary({ evenings: 3, kinds: 0, areas: 1 })).toBe("3 evenings");
  expect(passport.evenings(1)).toBe("1 evening");
});

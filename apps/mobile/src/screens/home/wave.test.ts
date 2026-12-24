import { rowLight } from "./wave";

describe("rowLight", () => {
  it("comes up from black only the first time, when nothing was there before", () => {
    expect(rowLight(0, 0, false, false)).toBe(0);
    expect(rowLight(1, 0, false, false)).toBe(1);
  });

  it("never leaves the list dark between two filters, however far each row is", () => {
    for (const own of [0, 0.2, 0.5, 1]) for (const gone of [0, 0.5, 1]) expect(rowLight(own, gone, true, false)).toBeGreaterThan(0.5);
  });

  it("does not dim a row that stays in its place when the new list is there at once", () => {
    expect(rowLight(0, 0, true, true)).toBe(1);
  });
});

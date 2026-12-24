import { closeVisit, openVisit, reelPlace, runVisit, untilWatchedMs } from "./reelWatch";

describe("reelPlace", () => {
  const at = { index: 1, settledIndex: 1, onTab: true, eventOpen: false };
  it.each([
    ["on the reel", {}, "here"],
    ["the next reel settled", { settledIndex: 2 }, "next"],
    ["the reel before settled", { settledIndex: 0 }, "back"],
    ["the event beside it", { eventOpen: true }, "event"],
    ["another tab", { onTab: false }, "left"],
    ["another tab, with the event left open", { onTab: false, eventOpen: true }, "left"],
    ["past a reel whose event was left open", { settledIndex: 2, eventOpen: true }, "next"],
  ])("%s", (_name, over, place) => {
    expect(reelPlace({ ...at, ...over })).toBe(place);
  });
});

describe("a visit", () => {
  it("adds up only the time the video moved", () => {
    let visit = openVisit(3);
    visit = runVisit(visit, true, 1_000);
    visit = runVisit(visit, false, 3_000);
    expect(untilWatchedMs(visit, 9_000)).toBe(1_000);
    visit = runVisit(visit, true, 10_000);
    expect(untilWatchedMs(visit, 10_400)).toBe(600);
    expect(untilWatchedMs(visit, 60_000)).toBe(0);
    expect(closeVisit(visit, "next", 12_250)).toEqual({ position: 3, seconds: 4.3, started: true, exit: "next" });
  });

  it("keeps its start when told twice that the video moves, and its time when told twice that it stopped", () => {
    let visit = runVisit(runVisit(openVisit(1), true, 0), true, 900);
    expect(untilWatchedMs(visit, 1_000)).toBe(2_000);
    visit = runVisit(runVisit(visit, false, 1_000), false, 5_000);
    expect(untilWatchedMs(visit, 5_000)).toBe(2_000);
  });

  it("says a video that never played did not start", () => {
    expect(closeVisit(openVisit(1), "next", 60_000)).toEqual({ position: 1, seconds: 0, started: false, exit: "next" });
  });

  it("was left when the reel went away under the person", () => {
    expect(closeVisit(openVisit(1), "here", 0).exit).toBe("left");
  });

  it("never loses time to a clock set back", () => {
    expect(closeVisit(runVisit(openVisit(1), true, 5_000), "back", 1_000).seconds).toBe(0);
  });
});

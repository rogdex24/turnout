import { act, renderHook } from "@testing-library/react-native";
import * as Reanimated from "react-native-reanimated";
import { PAGE_REST, useLoopClock } from "./useLoopClock";

describe("useLoopClock", () => {
  const setActive = jest.fn();
  let tick: (ms: number) => void = () => {};

  beforeEach(() => {
    jest.useFakeTimers();
    setActive.mockClear();
    jest.spyOn(Reanimated, "useFrameCallback").mockImplementation((callback) => {
      tick = (ms) => callback({ timestamp: 0, timeSincePreviousFrame: ms, timeSinceFirstFrame: 0 });
      return LOOP as never;
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });
  const LOOP = { setActive, isActive: false, callbackId: 1 };
  const run = (ms: number) => {
    for (let at = 0; at < ms; at += 40) tick(40);
  };

  it("slows to a stop and lets go of the frame loop", async () => {
    const { result } = await renderHook(() => useLoopClock(true, PAGE_REST));
    run(4000);
    expect(result.current.get()).toBeCloseTo(4, 0);
    run(2000);
    const stopped = result.current.get();
    expect(stopped).toBeCloseTo(5, 0);
    run(1000);
    expect(result.current.get()).toBe(stopped);
    expect(setActive).toHaveBeenLastCalledWith(true);
    await act(async () => jest.advanceTimersByTime(PAGE_REST * 1000));
    expect(setActive).toHaveBeenLastCalledWith(false);
  });

  it("never rests without a limit, and starts again when it is turned back on", async () => {
    const { result, rerender } = await renderHook(({ on, rest }: { on: boolean; rest?: number }) => useLoopClock(on, rest), {
      initialProps: { on: true, rest: undefined } as { on: boolean; rest?: number },
    });
    await act(async () => jest.advanceTimersByTime(60_000));
    expect(setActive).toHaveBeenLastCalledWith(true);
    await rerender({ on: false, rest: PAGE_REST });
    await rerender({ on: true, rest: PAGE_REST });
    const from = result.current.get();
    run(2000);
    expect(result.current.get()).toBeCloseTo(from + 2, 0);
  });
});

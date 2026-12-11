import { act, render, screen } from "@testing-library/react-native";
import { motion, springs } from "@turnout/design-tokens";
import { AccessibilityInfo, Animated, Text, View } from "react-native";
import { Enter, Reveal, useCelebrate } from "./motion";

const flush = () => act(() => new Promise<void>((resolve) => setImmediate(resolve)));

let spring: jest.SpyInstance;
let timing: jest.SpyInstance;

function reduceMotionIs(on: boolean) {
  jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(on);
}

beforeEach(() => {
  spring = jest.spyOn(Animated, "spring");
  timing = jest.spyOn(Animated, "timing");
});

afterEach(() => jest.restoreAllMocks());

function Celebrating({ moment }: { moment: () => void }) {
  const { style, celebrate } = useCelebrate();
  return (
    <Animated.View style={style}>
      <Text onPress={() => celebrate(moment)}>Posted</Text>
    </Animated.View>
  );
}

describe("with motion on", () => {
  beforeEach(() => reduceMotionIs(false));

  it("enter rises on the gentle spring while it fades", async () => {
    await render(
      <Enter>
        <Text>Hello</Text>
      </Enter>,
    );
    await flush();
    expect(spring).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ ...springs.gentle, toValue: 0, delay: 0 }));
    expect(timing).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ toValue: 1, duration: motion.fadeMs }));
  });

  it("reveal staggers the first items and caps the delay", async () => {
    await render(
      <View>
        {[0, 1, 9].map((index) => (
          <Reveal key={index} index={index}>
            <Text>{`Item ${index}`}</Text>
          </Reveal>
        ))}
      </View>,
    );
    await flush();
    const delays = spring.mock.calls.map(([, config]) => (config as { delay: number }).delay);
    expect(delays).toEqual([0, motion.revealStaggerMs, (motion.revealCap - 1) * motion.revealStaggerMs]);
  });

  it("celebrate plays its moment and pops on the snappy spring", async () => {
    const moment = jest.fn();
    await render(<Celebrating moment={moment} />);
    await act(() => screen.getByText("Posted").props.onPress());
    await flush();
    expect(moment).toHaveBeenCalledTimes(1);
    expect(spring).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ ...springs.snappy, toValue: motion.celebrateScale }));
  });
});

describe("with Reduce Motion on", () => {
  beforeEach(() => reduceMotionIs(true));

  it("enter and reveal only fade, with no spring and no stagger", async () => {
    await render(
      <>
        <Enter>
          <Text>Hello</Text>
        </Enter>
        <Reveal index={3}>
          <Text>Item</Text>
        </Reveal>
      </>,
    );
    await flush();
    expect(spring).not.toHaveBeenCalled();
    expect(timing).toHaveBeenCalledTimes(2);
    for (const [, config] of timing.mock.calls) expect(config).toEqual(expect.objectContaining({ toValue: 1, delay: 0 }));
    expect(screen.getByText("Hello")).toBeOnTheScreen();
  });

  it("celebrate still calls its moment, which stays silent itself, and does not scale", async () => {
    const moment = jest.fn();
    await render(<Celebrating moment={moment} />);
    await act(() => screen.getByText("Posted").props.onPress());
    await flush();
    expect(moment).toHaveBeenCalledTimes(1);
    expect(spring).not.toHaveBeenCalled();
  });
});

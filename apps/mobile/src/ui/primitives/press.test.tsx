import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { pressed, springs } from "@turnout/design-tokens";
import { Animated, Text } from "react-native";
import { Button } from "./Button";
import { Press } from "./press";

const touch = { nativeEvent: {}, persist: () => undefined };
const flat = () => screen.getByRole("button").props;

let spring: jest.SpyInstance;
let timing: jest.SpyInstance;
let now = 1000;

beforeEach(() => {
  now = 1000;
  jest.spyOn(performance, "now").mockImplementation(() => now);
  spring = jest.spyOn(Animated, "spring");
  timing = jest.spyOn(Animated, "timing");
});
afterEach(() => jest.restoreAllMocks());

function setup(props: Partial<React.ComponentProps<typeof Press>> = {}) {
  const onPress = jest.fn();
  return render(
    <Press effect="scale" accessibilityRole="button" onPress={onPress} {...props}>
      <Text>Go</Text>
    </Press>,
  ).then((view) => ({ ...view, onPress }));
}

it.each([
  ["scale", pressed.scale],
  ["scaleSmall", pressed.scaleSmall],
  ["dim", pressed.opacity],
] as const)("%s goes down fast", async (effect, toValue) => {
  await setup({ effect });
  await fireEvent(screen.getByRole("button"), "pressIn", touch);
  expect(timing).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ toValue, duration: pressed.inMs }));
});

it("a button springs back up and a row fades back", async () => {
  await setup();
  await fireEvent(screen.getByRole("button"), "pressIn", touch);
  await fireEvent(screen.getByRole("button"), "pressOut", touch);
  expect(spring).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ ...springs.press, toValue: 1 }));
  await screen.unmount();
  await setup({ effect: "dim" });
  await fireEvent(screen.getByRole("button"), "pressIn", touch);
  await fireEvent(screen.getByRole("button"), "pressOut", touch);
  expect(timing).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ toValue: 1, duration: pressed.outMs }));
});

it("a button its own press turns off comes back up", async () => {
  const view = await render(<Button title="Send" onPress={() => undefined} />);
  await fireEvent(screen.getByRole("button"), "pressIn", touch);
  expect(spring).not.toHaveBeenCalled();
  await view.rerender(<Button title="Send" loading onPress={() => undefined} />);
  expect(spring).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ toValue: 1 }));
});

it("a row takes one press in half a second, a checkbox and a button take every one", async () => {
  const row = await setup({ effect: "dim" });
  await fireEvent.press(screen.getByRole("button"));
  now += 200;
  await fireEvent.press(screen.getByRole("button"));
  expect(row.onPress).toHaveBeenCalledTimes(1);
  now += pressed.againMs;
  await fireEvent.press(screen.getByRole("button"));
  expect(row.onPress).toHaveBeenCalledTimes(2);
  await row.unmount();

  const box = await setup({ effect: "dim", accessibilityRole: "checkbox" });
  await fireEvent.press(screen.getByRole("checkbox"));
  await fireEvent.press(screen.getByRole("checkbox"));
  expect(box.onPress).toHaveBeenCalledTimes(2);
  await box.unmount();

  const button = await setup();
  await fireEvent.press(screen.getByRole("button"));
  await fireEvent.press(screen.getByRole("button"));
  expect(button.onPress).toHaveBeenCalledTimes(2);
});

it("the caller's own handlers and style still apply", async () => {
  const onPressIn = jest.fn();
  await setup({ onPressIn, style: { minHeight: 44 } });
  await fireEvent(screen.getByRole("button"), "pressIn", touch);
  await act(async () => undefined);
  expect(onPressIn).toHaveBeenCalledTimes(1);
  expect(flat().style).toEqual(expect.objectContaining({ minHeight: 44 }));
});

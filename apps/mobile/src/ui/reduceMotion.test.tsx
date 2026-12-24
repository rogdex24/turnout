import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AccessibilityInfo } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import * as Reanimated from "react-native-reanimated";
import { WelcomeView } from "@/screens/welcome/WelcomeView";
import { Sheet } from "./primitives/Sheet";

function reduceMotionIs(on: boolean) {
  jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(on);
}

const sheetAnimation = () => screen.container.queryAll((node) => node.props.animationType !== undefined)[0]?.props.animationType;

afterEach(() => jest.restoreAllMocks());

describe("Sheet under Reduce Motion", () => {
  it("slides up when Reduce Motion is off", async () => {
    reduceMotionIs(false);
    await render(<Sheet visible title="Title" onClose={jest.fn()} />);
    expect(sheetAnimation()).toBe("slide");
  });

  it("crossfades once Reduce Motion is on", async () => {
    reduceMotionIs(true);
    await render(<Sheet visible title="Title" onClose={jest.fn()} />);
    expect(sheetAnimation()).toBe("fade");
  });

  it("changes to a crossfade when the setting is turned on while it is open", async () => {
    reduceMotionIs(false);
    let listener: (value: boolean) => void = () => undefined;
    jest.spyOn(AccessibilityInfo, "addEventListener").mockImplementation((_event, handler) => {
      listener = handler as (value: boolean) => void;
      return { remove: jest.fn() };
    });
    await render(<Sheet visible title="Title" onClose={jest.fn()} />);
    expect(sheetAnimation()).toBe("slide");
    await act(async () => listener(true));
    expect(sheetAnimation()).toBe("fade");
  });
});

describe("WelcomeView under Reduce Motion", () => {
  it("opens on the invite with everything there, instead of waiting for the mark to gather", async () => {
    await render(<WelcomeView onDone={jest.fn()} />, { wrapper: GestureHandlerRootView });
    expect(screen.queryByTestId("welcome-skip")).toBeNull();
    await screen.unmount();
    jest.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    await render(<WelcomeView onDone={jest.fn()} />, { wrapper: GestureHandlerRootView });
    await fireEvent.press(screen.getByTestId("welcome-next"));
    expect(screen.getByTestId("welcome-card-2")).toBeOnTheScreen();
    expect(screen.getByTestId("welcome-skip")).toBeOnTheScreen();
  });
});

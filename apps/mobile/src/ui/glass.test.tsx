import { act, render, renderHook, screen } from "@testing-library/react-native";
import { CaretLeft } from "phosphor-react-native";
import { AccessibilityInfo } from "react-native";
import { IconButton } from "./primitives/IconButton";

const availability = { glass: true, api: true };
jest.mock("expo-glass-effect", () => {
  const { View } = jest.requireActual("react-native");
  return {
    GlassView: View,
    isLiquidGlassAvailable: () => availability.glass,
    isGlassEffectAPIAvailable: () => availability.api,
  };
});

// glassBuilt() is read once per module instance, so these cases load ./glass fresh and render nothing.
function freshGlassBuilt(): boolean {
  let value = false;
  jest.isolateModules(() => {
    value = require("./glass").glassBuilt();
  });
  return value;
}

function reduceTransparencyIs(on: boolean) {
  jest.spyOn(AccessibilityInfo, "isReduceTransparencyEnabled").mockResolvedValue(on);
}

afterEach(() => {
  jest.restoreAllMocks();
  availability.glass = true;
  availability.api = true;
});

describe("glassBuilt", () => {
  it("is true only when the OS has Liquid Glass and its API", () => {
    expect(freshGlassBuilt()).toBe(true);
    availability.api = false;
    expect(freshGlassBuilt()).toBe(false);
    availability.api = true;
    availability.glass = false;
    expect(freshGlassBuilt()).toBe(false);
  });
});

describe("useReduceTransparency", () => {
  it("follows the system setting", async () => {
    reduceTransparencyIs(true);
    const { useReduceTransparency } = require("./glass");
    const { result } = await renderHook(() => useReduceTransparency());
    await act(async () => undefined);
    expect(result.current).toBe(true);
  });
});

describe("a floating icon button", () => {
  it("is interactive glass, held dark on a photo, without the scrim disc", async () => {
    reduceTransparencyIs(false);
    await render(<IconButton icon={CaretLeft} label="Back" onPhoto onPress={jest.fn()} />);
    const glass = screen.getByTestId("icon-button-glass");
    expect(glass.props.isInteractive).toBe(true);
    expect(glass.props.colorScheme).toBe("dark");
    expect(screen.getByRole("button", { name: "Back" }).props.className).not.toContain("bg-scrim");
  });

  it("keeps the solid scrim disc under Reduce Transparency", async () => {
    reduceTransparencyIs(true);
    await render(<IconButton icon={CaretLeft} label="Back" onPhoto onPress={jest.fn()} />);
    await act(async () => undefined);
    expect(screen.queryByTestId("icon-button-glass")).toBeNull();
    expect(screen.getByRole("button", { name: "Back" }).props.className).toContain("bg-scrim");
  });

  it("does not apply to a button that sits in the layout", async () => {
    reduceTransparencyIs(false);
    await render(<IconButton icon={CaretLeft} label="Send" ring onPress={jest.fn()} />);
    expect(screen.queryByTestId("icon-button-glass")).toBeNull();
  });
});

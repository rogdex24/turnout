import { render, screen } from "@testing-library/react-native";
import { WarningCircle } from "phosphor-react-native";
import { AccessibilityInfo, Platform } from "react-native";
import { Note } from "./primitives/Note";
import { Text } from "./primitives/Text";

let announce: jest.SpyInstance;

beforeEach(() => {
  announce = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
});

afterEach(() => announce.mockRestore());

const said = () => announce.mock.calls.map(([message]) => message);

describe("VoiceOver hears what a live region shows", () => {
  it("says a live line when it appears and when it changes, once each", async () => {
    expect(Platform.OS).toBe("ios");
    await render(<Text accessibilityLiveRegion="polite">Wrong code</Text>);
    await screen.rerender(<Text accessibilityLiveRegion="polite">Wrong code</Text>);
    await screen.rerender(<Text accessibilityLiveRegion="polite">{["Try again in ", 30, "s"]}</Text>);
    expect(said()).toEqual(["Wrong code", "Try again in 30s"]);
    expect(announce).toHaveBeenCalledWith("Wrong code", { queue: true });
  });

  it("says nothing for text that is not a live region", async () => {
    await render(<Text>Wrong code</Text>);
    await screen.rerender(<Text accessibilityLiveRegion="none">Still wrong</Text>);
    expect(said()).toEqual([]);
  });

  it("says a live note, and leaves a plain note quiet", async () => {
    await render(<Note icon={WarningCircle}>Plain</Note>);
    await screen.rerender(
      <Note live icon={WarningCircle}>
        The upload did not go
      </Note>,
    );
    expect(said()).toEqual(["The upload did not go"]);
  });
});

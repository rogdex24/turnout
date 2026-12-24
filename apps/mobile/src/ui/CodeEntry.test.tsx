import { fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";
import { CodeEntry } from "./CodeEntry";

function Harness({ initial = "", onChange }: { initial?: string; onChange?: (text: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <CodeEntry
      testID="code"
      value={value}
      onChangeText={(text) => {
        setValue(text);
        onChange?.(text);
      }}
      label="6 digit code"
      progress={`${value.length} of 6 entered`}
    />
  );
}

describe("CodeEntry", () => {
  test("one field, named with its progress", async () => {
    await render(<Harness initial="48" />);
    expect(screen.getByLabelText("6 digit code, 2 of 6 entered")).toBeOnTheScreen();
  });

  test("shows each typed digit in its own box", async () => {
    await render(<Harness initial="481" />);
    for (const digit of ["4", "8", "1"]) expect(screen.getByText(digit, { includeHiddenElements: true })).toBeOnTheScreen();
  });

  test("typing keeps digits only and stops at six", async () => {
    const seen: string[] = [];
    await render(<Harness onChange={(text) => seen.push(text)} />);
    await fireEvent.changeText(screen.getByTestId("code-input"), "4a8 1");
    await fireEvent.changeText(screen.getByTestId("code-input"), "48192699");
    expect(seen).toEqual(["481", "481926"]);
  });

  test("a paste with words around the code keeps the digits", async () => {
    const seen: string[] = [];
    await render(<Harness onChange={(text) => seen.push(text)} />);
    await fireEvent.changeText(screen.getByTestId("code-input"), "Your code is 481926");
    expect(seen).toEqual(["481926"]);
  });

  test("a code typed in Telugu digits is kept as the same digits", async () => {
    const seen: string[] = [];
    await render(<Harness onChange={(text) => seen.push(text)} />);
    const telugu = [..."481926"].map((d) => String.fromCharCode(0xc66 + Number(d))).join("");
    await fireEvent.changeText(screen.getByTestId("code-input"), telugu);
    expect(seen).toEqual(["481926"]);
  });

  test("the hidden field asks for a one-time code, so the keyboard offers it", async () => {
    await render(<Harness />);
    const input = screen.getByTestId("code-input");
    expect(input.props.textContentType).toBe("oneTimeCode");
    expect(input.props.keyboardType).toBe("number-pad");
  });

  test("the ring sits on the next empty box once the field has focus", async () => {
    await render(<Harness initial="48" />);
    await fireEvent(screen.getByTestId("code-input"), "focus");
    const ringed = [0, 1, 2, 3, 4, 5].map((i) =>
      (screen.getByTestId(`code-box-${i}-face`, { includeHiddenElements: true }).props.className as string).includes("border-ink"),
    );
    expect(ringed).toEqual([false, false, true, false, false, false]);
  });

  describe("a full code that was answered", () => {
    /** The field as a screen holds it: `value` stays as given, so each change is the native text the test says. */
    async function open(props: { value: string; refused?: boolean; busy?: boolean }) {
      const onChangeText = jest.fn();
      const ui = (next: typeof props) => <CodeEntry testID="code" {...next} onChangeText={onChangeText} label="6 digit code" progress="" />;
      await render(ui(props));
      const input = () => screen.getByTestId("code-input");
      return {
        onChangeText,
        input,
        rerender: (next: typeof props) => screen.rerender(ui(next)),
        type: (text: string) => fireEvent.changeText(input(), text),
      };
    }

    test("while it is checked the keyboard stays and typing does nothing", async () => {
      const { input, type, onChangeText } = await open({ value: "111111", busy: true });
      await type("1111117");
      await type("11111");
      await fireEvent.press(input());
      expect(onChangeText).not.toHaveBeenCalled();
      expect(input().props.editable).not.toBe(false);
      // Android disables the input for `disabled` here, and that drops the keyboard.
      expect(input().props.accessibilityState).toEqual({ busy: true });
    });

    test("refused, its digits show muted over an empty field", async () => {
      const { input } = await open({ value: "482913", refused: true });
      expect(input().props.value).toBe("");
      expect(screen.getByText("9", { includeHiddenElements: true }).props.className).toContain("text-muted");
    });

    test("refused, the next key starts a new code and Backspace clears it", async () => {
      const { input, type, onChangeText } = await open({ value: "111111", refused: true });
      await type("7");
      expect(onChangeText).toHaveBeenLastCalledWith("7");
      await fireEvent(input(), "keyPress", { nativeEvent: { key: "Backspace" } });
      expect(onChangeText).toHaveBeenLastCalledWith("");
    });

    test("keys typed before the phone emptied the field are the new code, never the old six again", async () => {
      const { rerender, type, onChangeText } = await open({ value: "111111", busy: true });
      await rerender({ value: "111111", refused: true });
      await type("1111117");
      expect(onChangeText).toHaveBeenLastCalledWith("7");
      await rerender({ value: "7" });
      await type("11111178");
      expect(onChangeText).toHaveBeenLastCalledWith("78");
    });

    test("the same when a screen clears the code itself", async () => {
      const { rerender, type, onChangeText } = await open({ value: "482913", busy: true });
      await rerender({ value: "" });
      await type("4829137");
      expect(onChangeText).toHaveBeenLastCalledWith("7");
    });

    test("refused, a paste or a suggestion replaces it, also when the old digits are still in the field", async () => {
      const { type, onChangeText } = await open({ value: "111111", refused: true });
      await type("246810");
      expect(onChangeText).toHaveBeenLastCalledWith("246810");
      await type("111111135790");
      expect(onChangeText).toHaveBeenLastCalledWith("135790");
    });

    test("still standing, it takes no seventh key wherever the caret is", async () => {
      const { type, onChangeText } = await open({ value: "482913" });
      await type("4829137");
      await type("7482913");
      await type("4827913");
      expect(onChangeText).not.toHaveBeenCalled();
      await type("48291");
      expect(onChangeText).toHaveBeenLastCalledWith("48291");
      await type("482913135790");
      expect(onChangeText).toHaveBeenLastCalledWith("135790");
    });
  });

  test("the field is see-through, not at zero opacity, so screen readers and the device tests can find it", async () => {
    await render(<Harness />);
    const className = screen.getByTestId("code-input").props.className as string;
    expect(className.split(" ")).not.toContain("opacity-0");
    expect(className.split(" ")).toEqual(expect.arrayContaining(["text-transparent", "bg-transparent"]));
  });
});

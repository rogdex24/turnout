import { fireEvent, render, screen } from "@testing-library/react-native";
import { Keyboard, StyleSheet } from "react-native";
import { event } from "@/copy/event";
import { ShareSheet } from "./ShareSheet";

const copy = event.send;
const drafts = { plan: "The plan", ask: "The question" };

async function draw(sent = true) {
  const onSend = jest.fn().mockResolvedValue(sent);
  const onClose = jest.fn();
  await render(<ShareSheet drafts={drafts} link="The link" onSend={onSend} onClose={onClose} />);
  return { onSend, onClose };
}
const field = () => screen.getByTestId("share-message");
const pick = (which: "plan" | "ask") => fireEvent.press(screen.getByTestId(`share-${which}`));

describe("ShareSheet", () => {
  it("opens on the plan and shows the other message when it is picked", async () => {
    await draw();
    expect(screen.getByRole("radio", { name: copy.draft.plan })).toBeChecked();
    expect(field()).toHaveDisplayValue(drafts.plan);
    await pick("ask");
    expect(screen.getByRole("radio", { name: copy.draft.ask })).toBeChecked();
    expect(screen.getByRole("radio", { name: copy.draft.plan })).not.toBeChecked();
    expect(field()).toHaveDisplayValue(drafts.ask);
  });

  it("keeps the edits made to each message", async () => {
    const { onSend, onClose } = await draw();
    await fireEvent.changeText(field(), "My plan");
    await pick("ask");
    await fireEvent.changeText(field(), "My question");
    await pick("plan");
    expect(field()).toHaveDisplayValue("My plan");
    await pick("ask");
    await fireEvent.press(screen.getByTestId("share-send"));
    expect(onSend.mock.calls).toEqual([["ask", "My question"]]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not send an empty message, says so, and still sends the link", async () => {
    const { onSend } = await draw();
    await fireEvent.changeText(field(), " \n ");
    expect(screen.getByText(copy.empty)).toBeOnTheScreen();
    expect(screen.getByTestId("share-send")).toBeDisabled();
    await fireEvent.press(screen.getByTestId("share-send"));
    expect(onSend).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("share-link"));
    expect(onSend).toHaveBeenCalledWith("link", "The link");
  });

  it("stays open when the message did not go", async () => {
    const { onClose } = await draw(false);
    await fireEvent.press(screen.getByTestId("share-send"));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId("share-send")).toBeEnabled();
  });

  it("puts the keyboard away on a press behind it, and closes on the next one", async () => {
    const visible = jest.spyOn(Keyboard, "isVisible").mockReturnValue(true);
    const dismiss = jest.spyOn(Keyboard, "dismiss").mockImplementation(() => undefined);
    const { onClose } = await draw();
    await fireEvent.changeText(field(), "My plan");
    await fireEvent.press(screen.getByTestId("share-scrim"));
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(field()).toHaveDisplayValue("My plan");
    visible.mockReturnValue(false);
    await fireEvent.press(screen.getByTestId("share-scrim"));
    expect(onClose).toHaveBeenCalledTimes(1);
    visible.mockRestore();
    dismiss.mockRestore();
  });

  it("holds the field to a quarter of the window while the person types, and to its tallest message", async () => {
    await draw();
    const style = () => StyleSheet.flatten(field().props.style) as { minHeight: number; maxHeight?: number };
    await fireEvent(field(), "contentSizeChange", { nativeEvent: { contentSize: { width: 300, height: 900 } } });
    await pick("ask");
    await fireEvent(field(), "contentSizeChange", { nativeEvent: { contentSize: { width: 300, height: 80 } } });
    expect(style().minHeight).toBe(900);
    expect(style().maxHeight).toBeUndefined();
    await fireEvent(field(), "focus");
    expect(style().maxHeight).toBeLessThan(900);
    expect(style().minHeight).toBe(style().maxHeight);
  });
});

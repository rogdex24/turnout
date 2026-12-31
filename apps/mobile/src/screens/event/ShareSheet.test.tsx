import { fireEvent, render, screen } from "@testing-library/react-native";
import { Keyboard, StyleSheet } from "react-native";
import { event } from "@/copy/event";
import type { AskLanguage, ShareFacts } from "@/model/shareDrafts";
import { ShareSheet } from "./ShareSheet";

const copy = event.send;
const LINK = "https://go.example.com/e/abc123";
const INVITE = "https://go.example.com/i/abc123#to=";
const facts: ShareFacts = {
  title: "Quiz night",
  when: "Sat 2 Jan, 7:00 PM",
  day: "Sat 2 Jan",
  time: { hour: 19, minute: 0 },
  place: null,
  venue: "Phoenix Arena",
  map: null,
  host: null,
  ends: null,
  station: null,
  url: LINK,
};
const drafts = { plan: "The plan", facts };
const ASKED = copy.ask.en.write(facts, null);

async function draw(sent = true, from: string | null = "Arun", firstLanguage: AskLanguage = "en") {
  const onSend = jest.fn().mockResolvedValue(sent);
  const onClose = jest.fn();
  const onSee = jest.fn();
  const onLanguage = jest.fn();
  await render(
    <ShareSheet
      drafts={drafts}
      link="The link"
      from={from}
      firstLanguage={firstLanguage}
      onLanguage={onLanguage}
      onSend={onSend}
      onSee={onSee}
      onClose={onClose}
    />,
  );
  return { onSend, onSee, onClose, onLanguage };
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
    expect(field()).toHaveDisplayValue(ASKED);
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
    expect(onSend.mock.calls).toEqual([["ask", "My question", false, "en"]]);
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
    expect(onSend).toHaveBeenCalledWith("link", "The link", false, null);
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

  describe("with a first name", () => {
    const type = (name: string) => fireEvent.changeText(screen.getByTestId("share-name"), name);
    const asked = "I'm thinking of going to Quiz night on Sat 2 Jan, 7:00 PM, Phoenix Arena. Want to come? No stress if not.\n";

    it("asks only beside the question, and without a name sends the message as it always was", async () => {
      const { onSend } = await draw();
      expect(screen.queryByTestId("share-name")).toBeNull();
      await pick("ask");
      expect(screen.getByText(copy.nameHint)).toBeOnTheScreen();
      expect(screen.queryByTestId("share-see-invite")).toBeNull();
      await fireEvent.press(screen.getByTestId("share-send"));
      expect(onSend).toHaveBeenCalledWith("ask", asked + LINK, false, "en");
    });

    it("puts the name first and in the link, says where it goes, and shows the page", async () => {
      const { onSend, onSee } = await draw();
      await pick("ask");
      await type(" Priya ");
      expect(field()).toHaveDisplayValue(`Priya, ${asked}Your invite: ${INVITE}Priya&from=Arun`);
      expect(screen.getByText(copy.nameKept)).toBeOnTheScreen();
      await fireEvent.press(screen.getByTestId("share-see-invite"));
      expect(onSee).toHaveBeenCalledWith(`${INVITE}Priya&from=Arun`);
      await fireEvent.press(screen.getByTestId("share-send"));
      expect(onSend).toHaveBeenCalledWith("ask", expect.stringContaining(`${INVITE}Priya&from=Arun`), true, "en");
    });

    it("leaves the sender out when it has no name for them", async () => {
      await draw(true, null);
      await pick("ask");
      await type("Priya");
      expect(field()).toHaveDisplayValue(`Priya, ${asked}Your invite: ${INVITE}Priya`);
    });

    it("says letters only for a digit, and still sends the plain link", async () => {
      const { onSend } = await draw();
      await pick("ask");
      await type("Pr1ya");
      expect(screen.getByText(copy.nameRefused)).toBeOnTheScreen();
      expect(screen.queryByTestId("share-see-invite")).toBeNull();
      await fireEvent.press(screen.getByTestId("share-send"));
      expect(onSend).toHaveBeenCalledWith("ask", asked + LINK, false, "en");
    });

    it("changes only the link in a message the person has edited, there and back", async () => {
      const { onSend } = await draw();
      await pick("ask");
      await fireEvent.changeText(field(), `Come on\n${LINK}\nplease`);
      await type("Priya");
      expect(field()).toHaveDisplayValue(`Come on\n${INVITE}Priya&from=Arun\nplease`);
      await type("Priyanka");
      expect(field()).toHaveDisplayValue(`Come on\n${INVITE}Priyanka&from=Arun\nplease`);
      await fireEvent.press(screen.getByTestId("share-send"));
      expect(onSend).toHaveBeenLastCalledWith("ask", expect.anything(), true, "en");
    });

    it("goes back to the plain link when the name goes, and puts back no link the person took out", async () => {
      const { onSend } = await draw(false);
      await pick("ask");
      await type("Priya");
      await fireEvent.changeText(field(), `Come on\n${INVITE}Priya&from=Arun`);
      await type("");
      expect(field()).toHaveDisplayValue(`Come on\n${LINK}`);
      await fireEvent.changeText(field(), "Come on");
      await type("Asha");
      expect(field()).toHaveDisplayValue("Come on");
      await fireEvent.press(screen.getByTestId("share-send"));
      expect(onSend).toHaveBeenCalledWith("ask", "Come on", false, "en");
    });
  });
  describe("in another language", () => {
    const speak = (language: AskLanguage) => fireEvent.press(screen.getByTestId(`share-in-${language}`));

    it("offers it only beside the question, says which one is on, and remembers the pick", async () => {
      const { onSend, onLanguage } = await draw();
      expect(screen.queryByTestId("share-in-hi")).toBeNull();
      await pick("ask");
      expect(screen.getByRole("radio", { name: "English" })).toBeChecked();
      await speak("hi");
      expect(screen.getByRole("radio", { name: "Hindi" })).toBeChecked();
      expect(screen.getByRole("radio", { name: "English" })).not.toBeChecked();
      expect(field()).toHaveDisplayValue(copy.ask.hi.write(facts, null));
      expect(onLanguage.mock.calls).toEqual([["hi"]]);
      await fireEvent.press(screen.getByTestId("share-send"));
      expect(onSend).toHaveBeenCalledWith("ask", copy.ask.hi.write(facts, null), false, "hi");
    });

    it("opens on the one picked before", async () => {
      await draw(true, "Arun", "te");
      await pick("ask");
      expect(screen.getByRole("radio", { name: "Telugu" })).toBeChecked();
      expect(field()).toHaveDisplayValue(copy.ask.te.write(facts, null));
    });

    it("keeps the person's words in each language, and the link in all of them follows the name", async () => {
      await draw();
      await pick("ask");
      await fireEvent.changeText(field(), `Come on ${LINK}`);
      await speak("te");
      await fireEvent.changeText(field(), `Raa ${LINK}`);
      await speak("hi");
      await fireEvent.changeText(screen.getByTestId("share-name"), "Priya");
      expect(field()).toHaveDisplayValue(copy.ask.hi.write({ ...facts, url: `${INVITE}Priya&from=Arun` }, "Priya"));
      await speak("te");
      expect(field()).toHaveDisplayValue(`Raa ${INVITE}Priya&from=Arun`);
      await speak("en");
      expect(field()).toHaveDisplayValue(`Come on ${INVITE}Priya&from=Arun`);
    });
  });
});

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { welcome } from "@/copy/welcome";
import { WelcomeView } from "./WelcomeView";

const COUNT = welcome.cards.length;
const label = (n: number) => screen.getByTestId(`welcome-card-${n}`).props.accessibilityLabel as string;
const next = () => fireEvent.press(screen.getByTestId("welcome-next"));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

/** The first page, once the mark has gathered and the invite is in. */
async function open(onDone = jest.fn(), initialIndex?: number) {
  await render(<WelcomeView onDone={onDone} initialIndex={initialIndex} />, { wrapper: GestureHandlerRootView });
  // The wait for smooth frames, then the mark gathering.
  await act(async () => jest.advanceTimersByTime(1_500));
  await act(async () => jest.advanceTimersByTime(1_500));
  return onDone;
}

describe("WelcomeView", () => {
  it("has three pages, each read as one thing that ends in its place", async () => {
    await open();
    for (let n = 1; n <= COUNT; n++) {
      expect(label(n)).toContain(welcome.cards[n - 1]?.body);
      expect(label(n).endsWith(`${n} of 3`)).toBe(true);
      if (n < COUNT) await next();
    }
  });

  it("says before anyone comes in what is checked, in the plan's words", async () => {
    await open(jest.fn(), 2);
    expect(welcome.trust).toBe("Everyone signs in with a phone number.");
    expect(label(3)).toContain(welcome.trust);
    expect(screen.getByText(welcome.trust)).toBeOnTheScreen();
  });

  it("tells the guide promise: community events, newcomer details from hosts, reviews from people who went", () => {
    const [events, hosts, reviews] = welcome.cards.map((card) => `${card.headline} ${card.body}`);
    expect(events).toMatch(/board games/i);
    expect(events).toMatch(/new\sfaces/i);
    expect(hosts).toMatch(/hosts?\b/i);
    expect(hosts).toMatch(/newcomer/i);
    expect(reviews).toMatch(/how it felt/i);
    expect(reviews).toMatch(/went/i);
    expect(welcome.cards.map((card) => card.body).join(" ")).not.toMatch(/\b(gigs?|comedy|shows?|reels?|tickets?)\b/i);
  });

  it("Next moves along, and the last page is a slide that a screen reader presses like a button", async () => {
    const onDone = await open();
    await next();
    await next();
    expect(onDone).not.toHaveBeenCalled();
    const slide = screen.getByRole("button", { name: welcome.start });
    await fireEvent(slide, "accessibilityAction", { nativeEvent: { actionName: "activate" } });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("Skip ends it from the first or the second page and is gone on the last", async () => {
    const onDone = await open();
    await fireEvent.press(screen.getByRole("button", { name: welcome.skip }));
    expect(onDone).toHaveBeenCalledTimes(1);
    await next();
    expect(screen.getByRole("button", { name: welcome.skip })).toBeOnTheScreen();
    await next();
    expect(screen.queryByRole("button", { name: welcome.skip })).not.toBeOnTheScreen();
  });

  it("the bars are not read out, since each page already says its place", async () => {
    await open();
    expect(screen.getByTestId("welcome-dots", { includeHiddenElements: true }).props.importantForAccessibility).toBe("no-hide-descendants");
  });

  it("shrinks the card to the room the words leave on a short phone", async () => {
    await open();
    const scale = () => {
      const { transform } = StyleSheet.flatten(screen.getByTestId("welcome-invite").props.style) as { transform: { scale?: number }[] };
      return transform.find((part) => part.scale !== undefined)?.scale;
    };
    expect(scale()).toBe(1);
    const layout = (height: number) =>
      fireEvent(screen.getByTestId("welcome-room"), "layout", { nativeEvent: { layout: { width: 360, height } } });
    await layout(200);
    expect(scale()).toBeLessThan(0.8);
    const small = scale();
    // The next page leaves more room; the card in the hand does not change size.
    await layout(260);
    expect(scale()).toBe(small);
  });
});

import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { StyleSheet, View } from "react-native";
import { eventDetailFixture } from "@/api/eventFixtures";
import { EventView, type EventViewProps } from "./EventView";
import { useWash } from "./page";

// The library's mock leaves out reactions and scroll handlers and forgets a shared value between draws, and they are what this file is
// about: here a value is kept and the reactions run after each scroll.
const mockReactions = new Set<() => void>();
jest.mock("react-native-reanimated", () => {
  const { useEffect, useRef, useState } = require("react");
  const mock = require("react-native-reanimated/mock");
  return {
    ...mock,
    __esModule: true,
    // A light that crosses the page is still on its way.
    withTiming: (to: unknown) => to,
    useSharedValue: (first: unknown) => useState(() => mock.useSharedValue(first))[0],
    useAnimatedScrollHandler: (handler: (event: unknown) => void) => (event: { nativeEvent: unknown }) => {
      handler(event.nativeEvent);
      for (const react of mockReactions) react();
    },
    useAnimatedReaction: (prepare: () => unknown, react: (now: unknown, before: unknown) => void) => {
      const before = useRef(null);
      const run = () => {
        const now = prepare();
        react(now, before.current);
        before.current = now;
      };
      useEffect(() => {
        mockReactions.add(run);
        return () => void mockReactions.delete(run);
      });
    },
  };
});

const WINDOW = 1334; // Jest's phone
const LOWERED = 70; // what the transform a section waits in adds to a measure that counts transforms

type Measured = { props: { testID?: string } };

/** Lays the page out: each named part at its top and with its height, in the page and, lowered, in the window. */
async function layOut(places: Record<string, [top: number, height: number]>) {
  const { prototype } = View as unknown as { prototype: Record<"measureLayout" | "measureInWindow", jest.Mock> };
  prototype.measureLayout.mockImplementation(function (this: Measured, _of: unknown, on: (...at: number[]) => void) {
    const [top, height] = places[this.props.testID ?? ""] ?? [0, 0];
    on(0, top, 100, height);
  });
  prototype.measureInWindow.mockImplementation(function (this: Measured, on: (...at: number[]) => void) {
    const [top, height] = places[this.props.testID ?? ""] ?? [0, 0];
    on(0, top + LOWERED, 100, height);
  });
  for (const part of Object.keys(places))
    await fireEvent(screen.getByTestId(part, { includeHiddenElements: true }), "layout", {
      nativeEvent: { layout: { x: 0, y: places[part]?.[0], width: 100, height: places[part]?.[1] } },
    });
}

const props = (over: Partial<EventViewProps> = {}): EventViewProps => ({
  detail: { status: "ready", event: eventDetailFixture() },
  onBack: jest.fn(),
  onRetry: jest.fn(),
  onSeeEvents: jest.fn(),
  onOpenLink: jest.fn(),
  onBook: jest.fn(),
  onOpenHost: jest.fn(),
  saved: false,
  onToggleSave: jest.fn(),
  started: false,
  ...over,
});

const scrollTo = (y: number, content: number) =>
  act(() =>
    fireEvent(screen.getByTestId("event-scroll"), "scroll", {
      nativeEvent: {
        contentOffset: { x: 0, y },
        contentSize: { width: 750, height: content },
        layoutMeasurement: { width: 750, height: WINDOW },
      },
    }),
  );

const opacityOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID, { includeHiddenElements: true }).props.style).opacity;

it("docks Book at the end of a page that is only just long enough to scroll it away", async () => {
  await render(<EventView {...props()} />);
  await layOut({ "event-book-place": [440, 60] });
  await scrollTo(0, WINDOW + 460);
  expect(screen.queryByTestId("event-book-dock")).toBeNull();
  await scrollTo(460, WINDOW + 460);
  expect(screen.getByTestId("event-book-dock")).toBeOnTheScreen();
  await scrollTo(0, WINDOW + 460);
  expect(screen.queryByTestId("event-book-dock")).toBeNull();
});

it("shows the source credit at the end of a page with no Book button, though it stands under the mark", async () => {
  await render(<EventView {...props({ started: true })} />);
  await layOut({ "event-rest": [1500, 600], "event-credit": [500, 44] });
  await scrollTo(600, WINDOW + 740);
  await screen.rerender(<EventView {...props({ started: true })} />);
  expect(opacityOf("event-credit")).toBeLessThan(0.6);
  await scrollTo(740, WINDOW + 740);
  await screen.rerender(<EventView {...props({ started: true })} />);
  expect(opacityOf("event-credit")).toBe(1);
});

it("holds the part the finger is on while the other changes its height, with when to leave above the line between them", async () => {
  await render(<EventView {...props({ leaveTime: <View testID="leave-slot" />, goingAloneAction: <View testID="alone-slot" /> })} />);
  const held = () => screen.getByTestId("event-scroll").props.maintainVisibleContentPosition;
  const touch = (part: string, slot: string) => fireEvent(within(screen.getByTestId(part)).getByTestId(slot), "touchStartCapture");
  expect(held()).toEqual({ minIndexForVisible: 0 });
  await touch("event-rest", "alone-slot");
  expect(held()).toEqual({ minIndexForVisible: 1 });
  await touch("event-top", "leave-slot");
  expect(held()).toEqual({ minIndexForVisible: 0 });
});

it("opens the ripple where the finger last came down", async () => {
  const Told = ({ yes }: { yes: boolean }) => {
    useWash(yes);
    return null;
  };
  await render(<EventView {...props({ bookingAnswer: <Told yes={false} /> })} />);
  await fireEvent(screen.getByTestId("event-save"), "touchStart", { nativeEvent: { pageX: 90, pageY: 1000 } });
  await screen.rerender(<EventView {...props({ bookingAnswer: <Told yes /> })} />);
  const [ring] = screen.getByTestId("ripple", { includeHiddenElements: true }).children;
  const reach = Math.hypot(750, WINDOW);
  const { left, top } = StyleSheet.flatten(typeof ring === "object" ? ring.props.style : null);
  expect([left + reach, top + reach].map(Math.round)).toEqual([90, 1000]);
});

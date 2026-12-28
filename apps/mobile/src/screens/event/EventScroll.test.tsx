import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { StyleSheet, View } from "react-native";
import { eventDetailFixture } from "@/api/eventFixtures";
import { clearTestClients, json } from "@/api/testing";
import { booking } from "@/copy/booking";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { EventScreen } from "./EventScreen";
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
async function layOut(places: Record<string, [top: number, height: number]>, parts = Object.keys(places)) {
  const { prototype } = View as unknown as { prototype: Record<"measureLayout" | "measureInWindow", jest.Mock> };
  prototype.measureLayout.mockImplementation(function (this: Measured, _of: unknown, on: (...at: number[]) => void) {
    const [top, height] = places[this.props.testID ?? ""] ?? [0, 0];
    on(0, top, 100, height);
  });
  prototype.measureInWindow.mockImplementation(function (this: Measured, on: (...at: number[]) => void) {
    const [top, height] = places[this.props.testID ?? ""] ?? [0, 0];
    on(0, top + LOWERED, 100, height);
  });
  for (const part of parts)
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

describe("a page whose Book starts under the first screen", () => {
  const FOOT = WINDOW - 12; // where the docked Book ends, on a phone with no home indicator
  const docked = () => screen.queryByTestId("event-book-dock") !== null;
  const window = { "event-scroll": [0, WINDOW] as [number, number] };

  it("docks Book from the start, hands over where the docked one stood, and docks it again once Book is gone at the top", async () => {
    await render(<EventView {...props()} />);
    expect(docked()).toBe(false);
    await layOut({ ...window, "event-book-place": [WINDOW + 400, 60] });
    await scrollTo(0, 3 * WINDOW);
    expect(docked()).toBe(true);
    const there = WINDOW + 460 - FOOT;
    await scrollTo(there - 1, 3 * WINDOW);
    expect(docked()).toBe(true);
    await scrollTo(there, 3 * WINDOW);
    expect(docked()).toBe(false);
    await scrollTo(WINDOW + 460, 3 * WINDOW);
    expect(docked()).toBe(true);
  });

  it("does not dock a Book that is on the first screen, also while the page is pulled down", async () => {
    await render(<EventView {...props()} />);
    await layOut({ ...window, "event-book-place": [FOOT - 60, 60] });
    for (const y of [0, -80, 20]) {
      await scrollTo(y, 3 * WINDOW);
      expect(docked()).toBe(false);
    }
  });

  it("measures Book again when a line comes in above it", async () => {
    await render(<EventView {...props()} />);
    await layOut({ ...window, "event-book-place": [FOOT - 60, 60] });
    await scrollTo(0, 3 * WINDOW);
    expect(docked()).toBe(false);
    // Only the top of the page is laid out again: Book kept its place in the ticket.
    await layOut({ "event-book-place": [FOOT, 60], "event-top": [0, 2000] }, ["event-top"]);
    await scrollTo(1, 3 * WINDOW);
    expect(docked()).toBe(true);
  });

  it("does not dock a Book further down for someone who has booked, until it is gone at the top", async () => {
    await render(<EventView {...props({ booked: true })} />);
    await layOut({ ...window, "event-book-place": [WINDOW + 400, 60] });
    await scrollTo(0, 3 * WINDOW);
    expect(docked()).toBe(false);
    await scrollTo(WINDOW + 460, 3 * WINDOW);
    expect(docked()).toBe(true);
  });

  it.each([
    ["ask", true],
    ["booked", false],
  ])("goes by the member's own answer: %s", async (state, expected) => {
    const now = jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-29T10:00:00+05:30"));
    const event = eventDetailFixture();
    let answer: (reply: ReturnType<typeof json>) => void = () => undefined;
    const app = await createTestApp({
      me: meFixture(),
      welcomeSeen: true,
      routes: {
        [`GET /api/events/${event.id}`]: json(200, event),
        "GET /saves": json(200, { saves: [] }),
        [`GET /events/${event.id}/booking`]: () => new Promise((resolve) => (answer = resolve)),
      },
    });
    await render(
      <AppProviders deps={app.deps}>
        <EventScreen eventId={event.id} from="home" onBack={jest.fn()} onSeeEvents={jest.fn()} onOpenHost={jest.fn()} />
      </AppProviders>,
    );
    await screen.findByTestId("event-book-place");
    await layOut({ ...window, "event-book-place": [WINDOW + 400, 60] });
    await scrollTo(0, 3 * WINDOW);
    expect(docked()).toBe(false); // not known yet
    await act(async () => answer(json(200, { state })));
    await screen.findByText(state === "ask" ? booking.question : booking.booked);
    await scrollTo(1, 3 * WINDOW);
    expect(docked()).toBe(expected);
    clearTestClients();
    now.mockRestore();
  });

  it("docks nothing for an event with I'm coming in Book's place, or one that has begun", async () => {
    for (const over of [{ rsvpAction: <View testID="coming" /> }, { started: true }]) {
      await render(<EventView {...props(over)} />);
      await layOut(window);
      await scrollTo(0, 3 * WINDOW);
      expect(docked()).toBe(false);
      await screen.unmount();
    }
  });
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

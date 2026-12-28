import { fireEvent, render, screen, within } from "@testing-library/react-native";
import { Animated, Text } from "react-native";
import { eventDetailFixture, TICKETS_BY_WHO } from "@/api/eventFixtures";
import { event as copy } from "@/copy/event";
import { EventView, type EventViewProps } from "./EventView";

const mockClock = jest.fn();
jest.mock("@/ui/fx/useLoopClock", () => {
  const actual = jest.requireActual("@/ui/fx/useLoopClock");
  return {
    ...actual,
    useLoopClock: (on?: boolean, rest?: number) => {
      mockClock(on);
      return actual.useLoopClock(on, rest);
    },
  };
});

const base = (over: Partial<EventViewProps> = {}): EventViewProps => ({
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

const draw = async (over: Partial<EventViewProps> = {}) => {
  const props = base(over);
  await render(<EventView {...props} />);
  return props;
};

describe("EventView, a ready event", () => {
  it("shows the title, the date band, the venue and the price", async () => {
    await draw();
    expect(screen.getByTestId("event")).toBeOnTheScreen();
    expect(screen.getByLabelText(/^The Monsoon Theory, /)).toBeOnTheScreen();
    expect(screen.getByLabelText("FRI 30 OCT, 8:00 PM")).toBeOnTheScreen();
    expect(screen.getByText("Phoenix Arena")).toBeOnTheScreen();
    expect(screen.getByText("Hitec City")).toBeOnTheScreen();
    expect(screen.getByText("₹1,499")).toBeOnTheScreen();
    expect(screen.getByText("From")).toBeOnTheScreen();
  });

  it("uses the area alone when the source gave no venue name, and says Free for a free event", async () => {
    await draw({
      detail: {
        status: "ready",
        event: eventDetailFixture({
          is_free: true,
          price_min: null,
          price_max: null,
          venue: { name: null, area: "jubilee-hills", lat: null, lng: null },
        }),
      },
    });
    expect(screen.getByText("Jubilee Hills")).toBeOnTheScreen();
    expect(screen.getByText("Free")).toBeOnTheScreen();
    expect(screen.queryByText("From")).toBeNull();
  });

  it("lists the tickets in the source's words when prices depend on who you are, with no From over the lowest", async () => {
    await draw({ detail: { status: "ready", event: eventDetailFixture({ price_min: 3499, price_max: null, tickets: TICKETS_BY_WHO }) } });
    expect(screen.getByText("Prices differ")).toBeOnTheScreen();
    expect(screen.queryByText("From")).toBeNull();
    const rows = screen.getByTestId("event-tickets").children.map((row) => (typeof row === "string" ? row : row.props.accessibilityLabel));
    expect(rows).toEqual([
      "Early Bird Female Stag, ₹1,999",
      "Early Bird Male Stag, ₹2,999. Sold out",
      "Phase 1 Male Stag, ₹3,499",
      "Couple Entry with unlimited food and drinks, ₹4,499",
    ]);
  });

  it("lists a lone ticket only when it is sold out or not for everybody", async () => {
    const one = (name: string, sold_out = false) => eventDetailFixture({ price_max: null, tickets: [{ name, price: 1499, sold_out }] });
    await draw({ detail: { status: "ready", event: one("General") } });
    expect(screen.queryByTestId("event-tickets")).toBeNull();
    expect(screen.getByText("₹1,499")).toBeOnTheScreen();
    await draw({ detail: { status: "ready", event: one("Couple Entry") } });
    expect(screen.getByLabelText("Couple Entry, ₹1,499")).toBeOnTheScreen();
    expect(screen.getByText("See tickets")).toBeOnTheScreen();
    await draw({ detail: { status: "ready", event: one("General", true) } });
    expect(screen.getByLabelText("General, ₹1,499. Sold out")).toBeOnTheScreen();
  });

  it("leaves the price out when the source gave none", async () => {
    await draw({ detail: { status: "ready", event: eventDetailFixture({ price_min: null, price_max: null }) } });
    expect(screen.queryByText("From")).toBeNull();
  });

  it("opens the ticket page from the book button", async () => {
    const props = await draw();
    const buy = screen.getByTestId("event-book");
    expect(buy.props.accessibilityLabel).toBe(copy.bookLabel("BookMyShow"));
    await fireEvent.press(buy);
    expect(props.onBook).toHaveBeenCalledWith("https://example.com/tickets/monsoon-theory");
  });

  it("has no book button for a ticket address that is not a web page", async () => {
    await draw({ detail: { status: "ready", event: eventDetailFixture({ ticket_url: "javascript:alert(1)" }) } });
    expect(screen.queryByTestId("event-book")).toBeNull();
  });

  it("has no book button when the event has no ticket address", async () => {
    await draw({ detail: { status: "ready", event: eventDetailFixture({ ticket_url: "" }) } });
    expect(screen.queryByTestId("event-book")).toBeNull();
  });

  it("credits the source and opens its listing", async () => {
    const props = await draw();
    expect(screen.getByText(copy.creditPrefix(false))).toBeOnTheScreen();
    const link = screen.getByTestId("event-source");
    expect(link.props.accessibilityLabel).toBe(copy.creditLabel("BookMyShow", false));
    await fireEvent.press(link);
    expect(props.onOpenLink).toHaveBeenCalledWith("https://example.com/source/monsoon-theory");
  });

  it("credits the photo too when there is one", async () => {
    await draw({ detail: { status: "ready", event: eventDetailFixture({ image_url: "https://img.test/a.jpg" }) } });
    expect(screen.getByText("Listing and photo from")).toBeOnTheScreen();
  });

  it("shows the credit as plain text when its address is not a web page", async () => {
    await draw({ detail: { status: "ready", event: eventDetailFixture({ source: { name: "BookMyShow", url: "intent://x" } }) } });
    expect(screen.getByText(copy.credit("BookMyShow", false))).toBeOnTheScreen();
    expect(screen.queryByTestId("event-source")).toBeNull();
  });

  it("goes back from the back button", async () => {
    const props = await draw();
    await fireEvent.press(screen.getByTestId("back"));
    expect(props.onBack).toHaveBeenCalled();
  });
});

describe("EventView, over the page", () => {
  it("has Back and Share before the page in the element order", async () => {
    await draw({ shareAction: <Text testID="share-event">share</Text> });
    const ids = (JSON.stringify(screen.toJSON()).match(/"testID":"[^"]+"/g) ?? []).map((id) => id.slice(10, -1));
    const at = (id: string) => ids.indexOf(id);
    expect(at("back")).toBeGreaterThan(-1);
    expect(at("back")).toBeLessThan(at("share-event"));
    expect(at("share-event")).toBeLessThan(at("event-scroll"));
  });

  it("lets a name that is too long for the bar run out, and leaves a short one alone", async () => {
    await draw();
    const hidden = { includeHiddenElements: true };
    const line = within(screen.getByTestId("event-top-bar", hidden)).getByTestId("event-bar-title", hidden);
    await fireEvent(line, "layout", { nativeEvent: { layout: { width: 200 } } });
    await fireEvent(line, "contentSizeChange", 180, 30);
    expect(screen.queryByTestId("event-title-run-out", hidden)).toBeNull();
    await fireEvent(line, "contentSizeChange", 320, 30);
    expect(screen.getByTestId("event-title-run-out", hidden)).toBeTruthy();
  });
});

describe("EventView, the guide parts", () => {
  it("opens the host page from the host row", async () => {
    const props = await draw();
    const host = screen.getByTestId("event-host");
    expect(host.props.accessibilityLabel).toBe(copy.hostLabel("Monsoon Collective"));
    await fireEvent.press(host);
    expect(props.onOpenHost).toHaveBeenCalledWith("org-monsoon");
  });

  it("says how the event repeats, and names its tags", async () => {
    await draw();
    expect(screen.getByText("Repeats every last Friday, 8 pm")).toBeOnTheScreen();
    expect(screen.getByTestId("event-tags").props.accessibilityLabel).toBe("Tags: Solo-friendly, Beginner-friendly");
  });

  it("shows the going-alone notes", async () => {
    await draw();
    expect(screen.getByText("Most people come on their own. Find the host at the door.")).toBeOnTheScreen();
    expect(screen.getByLabelText(`${copy.goingAlone.skill}: ${copy.goingAlone.skillLevel.none_needed}`)).toBeOnTheScreen();
    expect(screen.getByLabelText(`${copy.goingAlone.languages}: English, Telugu`)).toBeOnTheScreen();
  });

  it("shows only what the host has said about the evening, as plain facts", async () => {
    const { newcomer } = eventDetailFixture();
    const said = { ...newcomer, food: "veg_available", alcohol: "served", taking_part: null } as const;
    await draw({ detail: { status: "ready", event: eventDetailFixture({ newcomer: said }) } });
    const block = within(screen.getByTestId("event-going-alone"));
    expect(block.getByLabelText("Food: Vegetarian food available")).toBeOnTheScreen();
    expect(block.getByLabelText("Drinks: Alcohol is served")).toBeOnTheScreen();
    expect(block.queryByText(copy.goingAlone.takingPart)).toBeNull();
    expect(block.queryByText(copy.goingAlone.findThem)).toBeNull();
  });

  it("moves how to find them above the ticket on the day, says it once, and drops it once the event is over", async () => {
    const event = eventDetailFixture({ newcomer: { ...eventDetailFixture().newcomer, find_us: "The long table by the yellow lamp" } });
    const props = await draw({ detail: { status: "ready", event } });
    const label = "How to find them: The long table by the yellow lamp";
    expect(within(screen.getByTestId("event-going-alone")).getByLabelText(label)).toBeOnTheScreen();
    expect(screen.queryByTestId("event-find-them")).toBeNull();

    const slot = (id: string) => <Text testID={id}>{id}</Text>;
    await screen.rerender(<EventView {...props} today leaveTime={slot("leave-slot")} gettingHome={slot("home-slot")} />);
    expect(within(screen.getByTestId("event-find-them")).getByText("The long table by the yellow lamp")).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: copy.goingAlone.findThem })).toBeOnTheScreen();
    expect(screen.queryByLabelText(label)).toBeNull();
    const tree = JSON.stringify(screen.toJSON());
    // When to leave never pushes it down.
    const places = ["event-find-them", "event-ticket", "leave-slot", "home-slot"].map((id) => tree.indexOf(`"${id}"`));
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(places).not.toContain(-1);

    // Begun, and still the day: someone can be late.
    await screen.rerender(<EventView {...props} today started />);
    expect(screen.getByTestId("event-find-them")).toBeOnTheScreen();
    await screen.rerender(<EventView {...props} started />);
    expect(screen.queryByText("The long table by the yellow lamp")).toBeNull();
  });

  it("leaves out the host row, the repeats line, the tags and the notes when there are none", async () => {
    await draw({
      detail: {
        status: "ready",
        event: eventDetailFixture({
          organiser: null,
          series: null,
          tags: ["mood:unknown"],
          newcomer: { note: null, skill_level: null, what_to_bring: null, typical_size: null, languages: [] },
        }),
      },
    });
    expect(screen.queryByTestId("event-host")).toBeNull();
    expect(screen.queryByTestId("event-repeats")).toBeNull();
    expect(screen.queryByTestId("event-tags")).toBeNull();
    expect(screen.queryByTestId("event-going-alone")).toBeNull();
  });

  it("saves and shows Saved", async () => {
    const props = await draw();
    await fireEvent.press(screen.getByTestId("event-save"));
    expect(props.onToggleSave).toHaveBeenCalled();
    await draw({ saved: true });
    expect(screen.getByText(copy.saved)).toBeOnTheScreen();
  });

  it("leaves out Book and Save once the event has started, and keeps the review action", async () => {
    await draw({ started: true, reviewAction: <Text>action slot</Text> });
    expect(screen.getByTestId("event-ticket")).toBeOnTheScreen();
    expect(screen.queryByTestId("event-book")).toBeNull();
    expect(screen.queryByTestId("event-save")).toBeNull();
    expect(screen.getByText("action slot")).toBeOnTheScreen();
  });

  it("draws the review slots it is given", async () => {
    await draw({ reviewAction: <Text>action slot</Text>, reviews: <Text>reviews slot</Text> });
    expect(screen.getByText("action slot")).toBeOnTheScreen();
    expect(screen.getByText("reviews slot")).toBeOnTheScreen();
  });
});

describe("EventView, changed or called off", () => {
  const change = {
    eventId: "monsoon-theory",
    time: {
      was: { startsAt: "2026-10-29T13:30:00.000Z", isAllDay: false },
      now: { startsAt: "2026-10-30T14:30:00.000Z", isAllDay: false },
    },
    place: { was: "Lamakaan", now: "Phoenix Arena" },
    backOn: false,
  };

  it("says what moved until the event starts, and keeps Book", async () => {
    const props = await draw({ change });
    expect(
      within(screen.getByTestId("event-changed")).getByText(
        "Was Thu 29 Oct, 7:00 PM, now Fri 30 Oct, 8:00 PM\nWas at Lamakaan, now at Phoenix Arena",
      ),
    ).toBeOnTheScreen();
    // It can come while the page is open, so a screen reader says it.
    expect(screen.getByRole("summary")).toHaveProp("accessibilityLiveRegion", "polite");
    expect(screen.getByTestId("event-book")).toBeOnTheScreen();
    await screen.rerender(<EventView {...props} started />);
    expect(screen.queryByTestId("event-changed")).toBeNull();
  });

  it("gives only the day for a date with no time, and says when an event is on again", async () => {
    await draw({
      change: {
        ...change,
        time: { ...change.time, was: { startsAt: "2026-10-28T18:30:00.000Z", isAllDay: true } },
        place: null,
        backOn: true,
      },
    });
    expect(screen.getByText("This event is on again.\nWas Thu 29 Oct, now Fri 30 Oct, 8:00 PM")).toBeOnTheScreen();
  });

  it("runs the bulbs and the light for an event that is on, and never for one that is called off", async () => {
    await draw();
    expect(mockClock).toHaveBeenCalledWith(true);
    mockClock.mockClear();
    await draw({ detail: { status: "ready", event: eventDetailFixture({ status: "called_off" }) } });
    expect(mockClock).toHaveBeenCalled();
    expect(mockClock).not.toHaveBeenCalledWith(true);
  });

  it("says a called-off event is off and offers nothing that leads to going", async () => {
    const slot = <Text testID="slot">slot</Text>;
    await draw({
      detail: { status: "ready", event: eventDetailFixture({ status: "called_off" }) },
      change,
      bookingAnswer: slot,
      rsvpAction: slot,
      gettingHome: slot,
      goingAloneAction: slot,
      reviewAction: slot,
      reviews: slot,
      seriesFollow: slot,
    });
    expect(within(screen.getByTestId("event-called-off")).getByText(copy.calledOff)).toBeOnTheScreen();
    expect(screen.getByText("Phoenix Arena")).toBeOnTheScreen();
    expect(screen.getByTestId("event-source")).toBeOnTheScreen();
    for (const id of ["slot", "event-book", "event-save", "event-ticket", "event-changed"]) expect(screen.queryByTestId(id)).toBeNull();
  });

  it("says when the listing was checked, and what an old one means only past three days", async () => {
    await draw({ checked: copy.checked(0) });
    expect(screen.getByTestId("event-checked")).toHaveTextContent("Checked today");
    expect([copy.checked(1), copy.checked(3)]).toEqual(["Checked yesterday", "Checked 3 days ago"]);
    expect(copy.checked(4)).toBe("Checked 4 days ago. It may have changed, so check before you go.");
  });
});

describe("EventView, go-together is parked", () => {
  it("has no Go button, looking count or how-it-works section", async () => {
    await draw();
    expect(screen.queryByTestId("event-go")).toBeNull();
    expect(screen.queryByTestId("event-looking")).toBeNull();
    expect(screen.getByTestId("event-book")).toBeOnTheScreen();
  });
});

describe("EventView, the other states", () => {
  it("shows a loading placeholder with a back button", async () => {
    await draw({ detail: { status: "loading" } });
    expect(screen.getByTestId("event-loading")).toBeOnTheScreen();
    expect(screen.getByTestId("back")).toBeOnTheScreen();
  });

  it("says the event is gone and offers the events", async () => {
    const props = await draw({ detail: { status: "not_found" } });
    expect(screen.getByText(copy.notFound.title)).toBeOnTheScreen();
    await fireEvent.press(screen.getByText(copy.notFound.action));
    expect(props.onSeeEvents).toHaveBeenCalled();
  });

  it("shows a plain error and retries", async () => {
    const props = await draw({ detail: { status: "error", kind: "server" } });
    await fireEvent.press(screen.getByText("Try again"));
    expect(props.onRetry).toHaveBeenCalled();
  });
});

describe("EventView, arriving", () => {
  let timing: jest.SpyInstance;
  beforeEach(() => {
    timing = jest.spyOn(Animated, "timing");
  });
  afterEach(() => timing.mockRestore());

  /** Whether the element fades in, by itself or with what is around it. */
  const fades = (testID: string) => {
    for (let node: ReturnType<typeof screen.getByTestId> | null = screen.getByTestId(testID); node; node = node.parent) {
      if (JSON.stringify(node.props.style ?? null).includes("opacity")) return true;
    }
    return false;
  };

  it("fades from the placeholder to the page, with the back button outside the fade", async () => {
    await draw({ detail: { status: "loading" } });
    await screen.rerender(<EventView {...base()} />);
    for (const part of ["event-marquee", "event-host", "event-ticket"]) expect([part, fades(part)]).toEqual([part, true]);
    expect(fades("back")).toBe(false);
  });

  it("is still when the event is there at once", async () => {
    await draw();
    expect(timing).not.toHaveBeenCalled();
  });

  it("fades in only the rest when the top came from a list", async () => {
    await draw({ detail: { status: "listed", event: eventDetailFixture(), read: { status: "loading" } } });
    await screen.rerender(<EventView {...base()} />);
    expect([fades("event-marquee"), fades("event-ticket")]).toEqual([false, true]);
  });
});

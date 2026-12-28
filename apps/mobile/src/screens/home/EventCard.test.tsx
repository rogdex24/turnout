import { fireEvent, render, screen } from "@testing-library/react-native";
import { eventFixture, TICKETS_BY_WHO, TICKETS_IN_A_RANGE } from "@/api/eventFixtures";
import { EventTile, FeaturedCard } from "./EventCard";

describe.each([
  ["FeaturedCard", FeaturedCard],
  ["EventTile", EventTile],
])("%s", (_name, Card) => {
  it("opens the event by its id", async () => {
    const onPress = jest.fn();
    await render(<Card event={eventFixture()} onPress={onPress} />);
    await fireEvent.press(screen.getByTestId("event-card-monsoon-theory"));
    expect(onPress).toHaveBeenCalledWith("monsoon-theory");
  });

  it("reads as one button: title, category, time, place and price, with no count of people", async () => {
    await render(<Card event={eventFixture()} onPress={jest.fn()} />);
    const label: string = screen.getByTestId("event-card-monsoon-theory").props.accessibilityLabel;
    expect(label).toContain("The Monsoon Theory");
    expect(label).toContain("Phoenix Arena, Hitec City");
    expect(label).toContain("1,499");
    expect(label).not.toMatch(/looking|going|interested/i);
  });

  it("drops the venue name when the source gave none, and the price when there is none", async () => {
    const event = eventFixture({ price_min: null, price_max: null, venue: { name: null, area: "jubilee-hills", lat: null, lng: null } });
    await render(<Card event={event} onPress={jest.fn()} />);
    const label: string = screen.getByTestId("event-card-monsoon-theory").props.accessibilityLabel;
    expect(label).toContain("Jubilee Hills");
    expect(label).not.toContain("null");
    expect(label).not.toContain("₹");
  });

  it("says that prices differ when they depend on who you are, and never gives one of them as the price", async () => {
    await render(<Card event={eventFixture({ price_min: 3499, price_max: null, tickets: TICKETS_BY_WHO })} onPress={jest.fn()} />);
    const label: string = screen.getByTestId("event-card-monsoon-theory").props.accessibilityLabel;
    expect(label).toContain("Prices differ.");
    expect(label).not.toMatch(/₹|From/);
    expect(screen.getByText("Prices differ")).toBeOnTheScreen();
    expect(screen.queryByText(/₹|From/)).toBeNull();
  });

  it.each(["Couple Entry", "Phase 1 Female"])("shows no amount when the only ticket is %s", async (name) => {
    const tickets = [{ name, price: 4499, sold_out: false }];
    await render(<Card event={eventFixture({ price_min: 4499, price_max: null, tickets })} onPress={jest.fn()} />);
    expect(screen.getByTestId("event-card-monsoon-theory").props.accessibilityLabel).toContain("See tickets.");
    expect(screen.queryByText(/₹/)).toBeNull();
  });

  it("says From for tickets anyone can choose between", async () => {
    await render(<Card event={eventFixture({ price_min: 799, price_max: null, tickets: TICKETS_IN_A_RANGE })} onPress={jest.fn()} />);
    expect(screen.getByTestId("event-card-monsoon-theory").props.accessibilityLabel).toContain("From ₹799.");
  });

  it("shows and reads the distance when it is given one", async () => {
    await render(<Card event={eventFixture()} distance="2.1 km" onPress={jest.fn()} />);
    expect(screen.getByText("2.1 km")).toBeOnTheScreen();
    expect(screen.getByTestId("event-card-monsoon-theory").props.accessibilityLabel).toContain("Hitec City. 2.1 km away.");
    await render(<Card event={eventFixture({ id: "far" })} onPress={jest.fn()} />);
    expect(screen.getByTestId("event-card-far").props.accessibilityLabel).not.toContain("away");
  });

  it("names the host and the newcomer badges, and leaves them out when there are none", async () => {
    await render(<Card event={eventFixture()} onPress={jest.fn()} />);
    expect(screen.getByText("by Monsoon Collective")).toBeOnTheScreen();
    expect(screen.getByText("Solo-friendly")).toBeOnTheScreen();
    expect(screen.getByText("Beginner-friendly")).toBeOnTheScreen();
    await render(<Card event={eventFixture({ id: "bare", organiser: null, tags: ["activity:quiz"] })} onPress={jest.fn()} />);
    expect(screen.queryByTestId("event-card-host-bare")).toBeNull();
    expect(screen.getByTestId("event-card-bare").props.accessibilityLabel).not.toContain("Hosted by");
  });
});

it("writes the date on a tile only in a list with no day headings", async () => {
  await render(<EventTile event={eventFixture()} onPress={jest.fn()} />);
  expect(screen.getByText("Fri 8:00 PM")).toBeOnTheScreen();
  await render(<EventTile event={eventFixture()} dated onPress={jest.fn()} />);
  expect(screen.getByText("Fri 30 Oct, 8:00 PM")).toBeOnTheScreen();
});

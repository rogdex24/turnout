import { fireEvent, render, screen } from "@testing-library/react-native";
import { eventFixture } from "@/api/eventFixtures";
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

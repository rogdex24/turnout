import { fireEvent, render, screen } from "@testing-library/react-native";
import { eventFixture } from "@/api/eventFixtures";
import { event as copy } from "@/copy/event";
import { EventView, type EventViewProps } from "./EventView";

const base = (over: Partial<EventViewProps> = {}): EventViewProps => ({
  detail: { status: "ready", show: eventFixture() },
  onBack: jest.fn(),
  onRetry: jest.fn(),
  onSeeEvents: jest.fn(),
  onOpenLink: jest.fn(),
  onBuy: jest.fn(),
  ...over,
});

const draw = async (over: Partial<EventViewProps> = {}) => {
  const props = base(over);
  await render(<EventView {...props} />);
  return props;
};

describe("EventView, a ready show", () => {
  it("shows the title, the date band, the venue and the price", async () => {
    await draw();
    expect(screen.getByTestId("show")).toBeOnTheScreen();
    expect(screen.getByLabelText(/^The Monsoon Theory, /)).toBeOnTheScreen();
    expect(screen.getByLabelText("FRI 30 OCT, 8:00 PM")).toBeOnTheScreen();
    expect(screen.getByText("Phoenix Arena")).toBeOnTheScreen();
    expect(screen.getByText("Hitec City")).toBeOnTheScreen();
    expect(screen.getByText("₹1,499")).toBeOnTheScreen();
    expect(screen.getByText(copy.from)).toBeOnTheScreen();
  });

  it("uses the area alone when the source gave no venue name, and says Free for a free show", async () => {
    await draw({
      detail: {
        status: "ready",
        show: eventFixture({
          is_free: true,
          price_min: null,
          price_max: null,
          venue: { name: null, area: "jubilee-hills", lat: null, lng: null },
        }),
      },
    });
    expect(screen.getByText("Jubilee Hills")).toBeOnTheScreen();
    expect(screen.getByText("Free")).toBeOnTheScreen();
    expect(screen.queryByText(copy.from)).toBeNull();
  });

  it("leaves the price out when the source gave none", async () => {
    await draw({ detail: { status: "ready", show: eventFixture({ price_min: null, price_max: null }) } });
    expect(screen.queryByText(copy.from)).toBeNull();
  });

  it("opens the ticket page in the browser from the buy button", async () => {
    const props = await draw();
    const buy = screen.getByTestId("show-buy");
    expect(buy.props.accessibilityLabel).toBe(copy.buyLabel("BookMyShow"));
    await fireEvent.press(buy);
    expect(props.onBuy).toHaveBeenCalledWith("https://example.com/tickets/monsoon-theory");
  });

  it("has no buy button for a ticket address that is not a web page", async () => {
    await draw({ detail: { status: "ready", show: eventFixture({ ticket_url: "javascript:alert(1)" }) } });
    expect(screen.queryByTestId("show-buy")).toBeNull();
  });

  it("has no buy button when the show has no ticket address", async () => {
    await draw({ detail: { status: "ready", show: eventFixture({ ticket_url: "" }) } });
    expect(screen.queryByTestId("show-buy")).toBeNull();
  });

  it("credits the source and opens its listing in the browser", async () => {
    const props = await draw();
    expect(screen.getByText(copy.creditPrefix)).toBeOnTheScreen();
    const link = screen.getByTestId("show-source");
    expect(link.props.accessibilityLabel).toBe(copy.creditLabel("BookMyShow"));
    await fireEvent.press(link);
    expect(props.onOpenLink).toHaveBeenCalledWith("https://example.com/source/monsoon-theory");
  });

  it("shows the credit as plain text when its address is not a web page", async () => {
    await draw({ detail: { status: "ready", show: eventFixture({ source: { name: "BookMyShow", url: "intent://x" } }) } });
    expect(screen.getByText(copy.credit("BookMyShow"))).toBeOnTheScreen();
    expect(screen.queryByTestId("show-source")).toBeNull();
  });

  it("goes back from the back button", async () => {
    const props = await draw();
    await fireEvent.press(screen.getByTestId("back"));
    expect(props.onBack).toHaveBeenCalled();
  });
});

describe("EventView, go-together is parked", () => {
  it("has no Go button, looking count or how-it-works section", async () => {
    await draw();
    expect(screen.queryByTestId("show-go")).toBeNull();
    expect(screen.queryByTestId("show-looking")).toBeNull();
    expect(screen.getByTestId("show-buy")).toBeOnTheScreen();
  });
});

describe("EventView, the other states", () => {
  it("shows a loading placeholder with a back button", async () => {
    await draw({ detail: { status: "loading" } });
    expect(screen.getByTestId("show-loading")).toBeOnTheScreen();
    expect(screen.getByTestId("back")).toBeOnTheScreen();
  });

  it("says the show is gone and offers the shows", async () => {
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

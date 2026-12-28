import { fireEvent, render, screen } from "@testing-library/react-native";
import { LAST_TRAIN } from "@turnout/contract/metro";
import { eventDetailFixture } from "@/api/eventFixtures";
import { event as copy } from "@/copy/event";
import { GettingHome } from "./GettingHome";

const NOW = Date.parse("2026-12-28T12:00:00+05:30");
const MADHAPUR = { lat: 17.4472, lng: 78.4005 };

async function draw(
  venue: { lat: number | null; lng: number | null; name?: string | null } = MADHAPUR,
  starts = "19:00",
  ends: string | null = null,
) {
  const props = { onDirections: jest.fn(), onOpenLink: jest.fn() };
  await render(
    <GettingHome
      event={eventDetailFixture({
        venue: { name: "Phoenix Arena", area: "hitec-city", ...venue },
        starts_at: `2027-01-02T${starts}:00+05:30`,
        ends_at: ends && `2027-01-02T${ends}:00+05:30`,
      })}
      now={NOW}
      {...props}
    />,
  );
  return props;
}

describe("GettingHome", () => {
  it("names the station in one line for a screen reader, on a line that runs on", async () => {
    await draw();
    expect(screen.getByLabelText("Madhapur metro, Blue Line. About 1.1 km away in a straight line")).toBeOnTheScreen();
    expect(screen.getByTestId("metro-line-through", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText("End time not listed.")).toBeOnTheScreen();
  });

  it("ends the rail at an end station", async () => {
    await draw({ lat: 17.4422, lng: 78.3772 });
    expect(screen.getByTestId("metro-line-end", { includeHiddenElements: true })).toBeTruthy();
  });

  it("opens the metro's own page and the way to the venue", async () => {
    const props = await draw();
    await fireEvent.press(screen.getByTestId("metro-timings"));
    expect(props.onOpenLink).toHaveBeenCalledWith(LAST_TRAIN.url);
    const directions = screen.getByTestId("event-directions");
    expect(directions.props.accessibilityLabel).toBe(copy.directionsLabel("Phoenix Arena"));
    await fireEvent.press(directions);
    expect(props.onDirections).toHaveBeenCalledWith(MADHAPUR);
  });

  it("says to plan a ride far from the metro, with no link to its timings", async () => {
    await draw({ lat: 17.25, lng: 78.3 });
    expect(screen.getByText(/no metro station near/)).toBeOnTheScreen();
    expect(screen.queryByTestId("metro-timings")).toBeNull();
    expect(screen.getByTestId("event-directions")).toBeOnTheScreen();
  });

  it("has no distance and no Directions without an exact point", async () => {
    await draw({ lat: null, lng: null });
    expect(screen.queryByTestId("metro-station")).toBeNull();
    expect(screen.queryByTestId("event-directions")).toBeNull();
    expect(screen.getByTestId("metro-timings")).toBeOnTheScreen();
  });

  it("is only Directions by day, and nothing by day with no point", async () => {
    await draw(MADHAPUR, "10:00", "12:00");
    expect(screen.queryByText("Getting home")).toBeNull();
    expect(screen.getByTestId("event-directions")).toBeOnTheScreen();
    await screen.unmount();
    await draw({ lat: null, lng: null }, "10:00", "12:00");
    expect(screen.queryByTestId("getting-home")).toBeNull();
  });
});

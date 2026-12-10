import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Linking } from "react-native";
import { eventDetailFixture } from "@/api/eventFixtures";
import { queryKeys } from "@/api/keys";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { common } from "@/copy/common";
import { event as copy } from "@/copy/event";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { EventScreen } from "./EventScreen";

const mockTrack = jest.fn();
jest.mock("@/analytics", () => ({ telemetry: () => ({ start: () => undefined, setConsent: () => undefined, track: mockTrack }) }));

let openURL: jest.SpyInstance;
beforeEach(() => {
  openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
});

afterEach(() => {
  clearTestClients();
  openURL.mockRestore();
  mockTrack.mockClear();
});

async function open(routes: Record<string, RouteReply | RouteReply[]> = {}, publicId = "monsoon-theory") {
  const onBack = jest.fn();
  const onSeeEvents = jest.fn();
  const app = await createTestApp({
    me: meFixture({ handle: { state: "approved" } }),
    welcomeSeen: true,
    routes: { [`GET /api/events/${publicId}`]: json(200, eventDetailFixture()), ...routes },
  });
  await render(
    <AppProviders deps={app.deps}>
      <EventScreen publicId={publicId} onBack={onBack} onSeeEvents={onSeeEvents} />
    </AppProviders>,
  );
  return { ...app, onBack, onSeeEvents, publicId };
}

describe("EventScreen", () => {
  it("loads the show by its public id with no token, and shows it", async () => {
    const app = await open();
    expect(await screen.findByTestId("show-ticket")).toBeOnTheScreen();
    expect(screen.getByText("Phoenix Arena")).toBeOnTheScreen();
    const [call] = app.transport.callsTo("GET /api/events/monsoon-theory") as unknown as { headers: Record<string, string> }[];
    expect(call?.headers.authorization).toBeUndefined();
  });

  it("shows a placeholder first", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await open({
      "GET /api/events/monsoon-theory": async () => {
        await held;
        return json(200, eventDetailFixture());
      },
    });
    expect(screen.getByTestId("show-loading")).toBeOnTheScreen();
    await act(async () => release());
    expect(await screen.findByTestId("show-ticket")).toBeOnTheScreen();
  });

  it("hands the ticket and the listing to the browser", async () => {
    await open();
    await fireEvent.press(await screen.findByTestId("show-buy"));
    expect(openURL).toHaveBeenLastCalledWith("https://example.com/tickets/monsoon-theory");
    await fireEvent.press(screen.getByTestId("show-source"));
    expect(openURL).toHaveBeenLastCalledWith("https://example.com/source/monsoon-theory");
  });

  it("does not hand anything but a web address to the browser", async () => {
    await open({
      "GET /api/events/monsoon-theory": json(200, eventDetailFixture({ source: { name: "BookMyShow", url: "tel:+910000000100" } })),
    });
    await screen.findByTestId("show-ticket");
    expect(screen.queryByTestId("show-source")).toBeNull();
    expect(openURL).not.toHaveBeenCalled();
  });

  it("does not crash when the browser cannot open the link", async () => {
    openURL.mockRejectedValue(new Error("no browser"));
    await open();
    await fireEvent.press(await screen.findByTestId("show-buy"));
    expect(screen.getByTestId("show")).toBeOnTheScreen();
  });

  it("counts the funnel: the show once it is on screen, and Buy", async () => {
    await open();
    await screen.findByTestId("show-ticket");
    expect(mockTrack).toHaveBeenCalledWith("event_viewed", { event_id: "monsoon-theory" });
    await fireEvent.press(screen.getByTestId("show-buy"));
    expect(mockTrack).toHaveBeenCalledWith("book_tapped", { event_id: "monsoon-theory" });
    expect(mockTrack.mock.calls.filter(([name]) => name === "event_viewed")).toHaveLength(1);
  });

  it("does not count a view for a show that did not load", async () => {
    await open({ "GET /api/events/monsoon-theory": json(404, { error: "not_found" }) });
    expect(await screen.findByText(copy.notFound.title)).toBeOnTheScreen();
    expect(mockTrack).not.toHaveBeenCalledWith("event_viewed", expect.anything());
  });

  it("says so when the show is gone (404) and sends the person to the shows", async () => {
    const { onSeeEvents } = await open({ "GET /api/events/monsoon-theory": json(404, { error: "not_found" }) });
    expect(await screen.findByText(copy.notFound.title)).toBeOnTheScreen();
    await fireEvent.press(screen.getByText(copy.notFound.action));
    expect(onSeeEvents).toHaveBeenCalled();
  });

  it("shows a plain error with Try again for another failure, and the retry loads the show", async () => {
    const app = await open({ "GET /api/events/monsoon-theory": json(400, { error: "bad" }) });
    app.queryClient.setQueryDefaults(queryKeys.eventDetail(app.publicId), { retry: false });
    await act(() => app.queryClient.invalidateQueries({ queryKey: queryKeys.eventDetail(app.publicId) }));
    expect(await screen.findByText(common.errorGeneric)).toBeOnTheScreen();
    app.transport.set("GET /api/events/monsoon-theory", json(200, eventDetailFixture()));
    await fireEvent.press(screen.getByText(common.retry));
    expect(await screen.findByTestId("show-ticket")).toBeOnTheScreen();
  });

  it("goes back from the back button", async () => {
    const { onBack } = await open();
    // The loading view has its own back button, which the loaded show replaces; press the one that stays.
    await screen.findByTestId("show-ticket");
    await fireEvent.press(screen.getByTestId("back"));
    expect(onBack).toHaveBeenCalled();
  });
});

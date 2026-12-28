import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { SavedEvent } from "@turnout/contract/app/activity";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { common } from "@/copy/common";
import { saved as copy } from "@/copy/saved";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { SavedScreen } from "./SavedScreen";
import { SavedView, savedLine } from "./SavedView";

afterEach(() => clearTestClients());

const quiz: SavedEvent = {
  eventId: "ev-1",
  title: "Quiz night",
  startsAt: "2026-12-12T13:30:00.000Z",
  isAllDay: false,
  savedAt: "2026-12-10T10:00:00.000Z",
  area: "kondapur",
  venueName: null,
};

const NO_CONTENT = { status: 204, text: "", retryAfter: null };

async function open(routes: Record<string, RouteReply | RouteReply[]>) {
  const app = await createTestApp({ me: meFixture(), welcomeSeen: true, routes });
  const props = { onOpenEvent: jest.fn(), onOpenHost: jest.fn(), onFindEvents: jest.fn() };
  await render(
    <AppProviders deps={app.deps}>
      <SavedScreen {...props} />
    </AppProviders>,
  );
  return { ...props, transport: app.transport };
}

it("lists saved events, followed hosts and followed series, and opens each event and host", async () => {
  const props = await open({
    "GET /saves": json(200, { saves: [quiz] }),
    "GET /follows": json(200, {
      follows: [
        { kind: "organiser", id: "org-1", name: "Boardroom Club", followedAt: "2026-12-01T00:00:00.000Z" },
        { kind: "series", id: "ser-1", name: "Saturday games", followedAt: "2026-12-01T00:00:00.000Z" },
      ],
    }),
  });
  await fireEvent.press(await screen.findByTestId("saved-event-ev-1"));
  expect(props.onOpenEvent).toHaveBeenCalledWith("ev-1");
  await fireEvent.press(screen.getByTestId("saved-host-org-1"));
  expect(props.onOpenHost).toHaveBeenCalledWith("org-1");
  expect(screen.getByText(copy.series)).toBeOnTheScreen();
  expect(screen.getByTestId("saved-series-ser-1")).toBeOnTheScreen();
});

it("unfollows a series from Saved at once and tells the server", async () => {
  const { transport } = await open({
    "GET /saves": json(200, { saves: [] }),
    "GET /follows": [
      json(200, { follows: [{ kind: "series", id: "ser-1", name: "Saturday games", followedAt: "2026-12-01T00:00:00.000Z" }] }),
      json(200, { follows: [] }),
    ],
    "DELETE /series/ser-1/follow": NO_CONTENT,
  });
  await fireEvent.press(await screen.findByLabelText(copy.unfollowLabel("Saturday games")));
  await waitFor(() => expect(screen.queryByTestId("saved-series-ser-1")).toBeNull());
  expect(transport.callsTo("DELETE /series/ser-1/follow")).toHaveLength(1);
});

it("gives each empty section its own line back to Events", async () => {
  const props = await open({ "GET /saves": json(200, { saves: [] }), "GET /follows": json(200, { follows: [] }) });
  expect(await screen.findByText(copy.noEvents)).toBeOnTheScreen();
  expect(screen.getByText(copy.noHosts)).toBeOnTheScreen();
  expect(screen.queryByText(copy.series)).toBeNull();
  await fireEvent.press(screen.getByLabelText(copy.findHosts));
  expect(props.onFindEvents).toHaveBeenCalled();
});

it("keeps an event that is not listed any more, says what is known, and lets the person take it out", async () => {
  const off = { ...quiz, eventId: "ev-off", title: "Called off night", status: "called_off" };
  const unlisted = { ...quiz, eventId: "ev-gone", title: "Lost listing", startsAt: "2026-12-11T13:30:00.000Z", status: "delisted" };
  const { transport, ...props } = await open({
    "GET /saves": [json(200, { saves: [quiz], gone: [unlisted, off] }), json(200, { saves: [quiz], gone: [off] })],
    "GET /follows": json(200, { follows: [] }),
    "DELETE /events/ev-gone/save": NO_CONTENT,
  });
  // One list by time, so the unlisted one of the day before comes first.
  const tickets = await screen.findAllByTestId(/^saved-event-/);
  expect(tickets.map((ticket) => ticket.props.testID)).toEqual(["saved-event-ev-gone", "saved-event-ev-1", "saved-event-ev-off"]);
  expect(screen.getByLabelText(/^Called off night, Called off, /)).toBeOnTheScreen();
  expect(screen.getByText(copy.delisted)).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId("saved-event-ev-gone"));
  expect(props.onOpenEvent).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId("saved-event-ev-off"));
  await waitFor(() => expect(props.onOpenEvent).toHaveBeenCalledWith("ev-off"));
  expect(screen.queryByLabelText(copy.removeLabel(quiz.title))).toBeNull();
  await fireEvent.press(screen.getByLabelText(copy.removeLabel("Lost listing")));
  await waitFor(() => expect(screen.queryByTestId("saved-event-ev-gone")).toBeNull());
  expect(transport.callsTo("DELETE /events/ev-gone/save")).toHaveLength(1);
});

it("writes the day in Indian time and the area when there is no venue", () => {
  expect(savedLine(quiz)).toBe("Sat 12 Dec, 7:00 PM, Kondapur");
  expect(savedLine({ ...quiz, isAllDay: true, venueName: "Lamakaan" })).toBe("Sat 12 Dec, Lamakaan");
});

it("keeps the error on screen, with the button busy, while Try again waits", async () => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let failed = false;
  await open({
    "GET /saves": async () => {
      if (!failed) {
        failed = true;
        return json(404, { error: { code: "not_found", message: "x" } });
      }
      await gate;
      return json(200, { saves: [quiz] });
    },
    "GET /follows": json(200, { follows: [] }),
  });
  await fireEvent.press(await screen.findByRole("button", { name: common.retry }));
  await waitFor(() => expect(screen.getByRole("button", { name: common.retry })).toBeBusy());
  expect(screen.queryByLabelText(copy.loading)).toBeNull();
  await act(async () => release());
  expect(await screen.findByTestId("saved-event-ev-1")).toBeOnTheScreen();
  expect(screen.queryByText(common.errorTitle)).toBeNull();
});

describe("an event changed on its own page", () => {
  afterEach(() => jest.restoreAllMocks());

  it("is on the page before it is opened again when it was just saved", async () => {
    const front = jest.spyOn(require("expo-router/build/react-navigation/core/useIsFocused"), "useIsFocused");
    front.mockReturnValue(false);
    const none = {
      onOpenEvent: jest.fn(),
      onOpenHost: jest.fn(),
      onRemove: jest.fn(),
      onUnfollowSeries: jest.fn(),
      onFindEvents: jest.fn(),
      onRetry: jest.fn(),
    };
    await render(<SavedView state={{ status: "ready", saves: [], hosts: [], series: [] }} {...none} />);
    await screen.rerender(<SavedView state={{ status: "ready", saves: [quiz], hosts: [], series: [] }} {...none} />);
    expect(screen.getByTestId("saved-event-ev-1")).toBeOnTheScreen();
  });

  it("is still there on the way back when it was taken out, and leaves once the page has arrived", async () => {
    const front = jest.spyOn(require("expo-router/build/react-navigation/core/useIsFocused"), "useIsFocused");
    const view = (saves: SavedEvent[]) => (
      <SavedView
        state={{ status: "ready", saves, hosts: [], series: [] }}
        onOpenEvent={jest.fn()}
        onOpenHost={jest.fn()}
        onRemove={jest.fn()}
        onUnfollowSeries={jest.fn()}
        onFindEvents={jest.fn()}
        onRetry={jest.fn()}
      />
    );
    front.mockReturnValue(true);
    await render(view([quiz]));
    front.mockReturnValue(false);
    await screen.rerender(view([quiz]));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
    await screen.rerender(view([]));
    expect(screen.getByTestId("saved-event-ev-1")).toBeOnTheScreen();
    front.mockReturnValue(true);
    await screen.rerender(view([]));
    expect(screen.getByTestId("saved-event-ev-1")).toBeOnTheScreen();
    await waitFor(() => expect(screen.queryByTestId("saved-event-ev-1")).toBeNull());
  });
});

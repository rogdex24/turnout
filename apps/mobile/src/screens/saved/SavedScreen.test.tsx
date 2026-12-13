import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { SavedEvent } from "@turnout/contract/app/activity";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { saved as copy } from "@/copy/saved";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { SavedScreen } from "./SavedScreen";
import { savedLine } from "./SavedView";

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

it("writes the day in Indian time and the area when there is no venue", () => {
  expect(savedLine(quiz)).toBe("Sat 12 Dec, 7:00 PM, Kondapur");
  expect(savedLine({ ...quiz, isAllDay: true, venueName: "Lamakaan" })).toBe("Sat 12 Dec, Lamakaan");
});

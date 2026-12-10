import { fireEvent, render, screen } from "@testing-library/react-native";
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

async function open(routes: Record<string, RouteReply | RouteReply[]>) {
  const app = await createTestApp({ me: meFixture(), welcomeSeen: true, routes });
  const props = { onOpenEvent: jest.fn(), onOpenHost: jest.fn(), onFindEvents: jest.fn() };
  await render(
    <AppProviders deps={app.deps}>
      <SavedScreen {...props} />
    </AppProviders>,
  );
  return props;
}

it("lists saved events and followed hosts, and opens each", async () => {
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
  expect(screen.queryByText("Saturday games")).toBeNull();
});

it("gives each empty section its own line back to Events", async () => {
  const props = await open({ "GET /saves": json(200, { saves: [] }), "GET /follows": json(200, { follows: [] }) });
  expect(await screen.findByText(copy.noEvents)).toBeOnTheScreen();
  expect(screen.getByText(copy.noHosts)).toBeOnTheScreen();
  await fireEvent.press(screen.getByLabelText(copy.findHosts));
  expect(props.onFindEvents).toHaveBeenCalled();
});

it("writes the day in Indian time and the area when there is no venue", () => {
  expect(savedLine(quiz)).toBe("Sat 12 Dec, 7:00 PM, Kondapur");
  expect(savedLine({ ...quiz, isAllDay: true, venueName: "Lamakaan" })).toBe("Sat 12 Dec, Lamakaan");
});

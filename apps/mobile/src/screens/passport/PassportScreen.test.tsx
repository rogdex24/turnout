import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { queryKeys } from "@/api/keys";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { passport as copy } from "@/copy/passport";
import { passportFixture } from "@/model/passportFixtures";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { PassportScreen } from "./PassportScreen";

const mockTrack = jest.fn();
jest.mock("@/analytics", () => ({ telemetry: () => ({ start: () => undefined, track: mockTrack, setArea: () => undefined }) }));

afterEach(() => {
  clearTestClients();
  mockTrack.mockClear();
});

const REMOVE = "DELETE /events/ev-1/attendance";
const GONE = { status: 204, text: "", retryAfter: null };
const refusal = json(403, { error: { code: "forbidden", message: "x" } });

async function open(count: number, routes: Record<string, RouteReply | RouteReply[]> = {}) {
  const app = await createTestApp({
    me: meFixture(),
    welcomeSeen: true,
    routes: { "GET /me/passport": json(200, { stamps: passportFixture(count) }), ...routes },
  });
  const onOpenEvent = jest.fn();
  const onSeeEvents = jest.fn();
  await render(
    <AppProviders deps={app.deps}>
      <PassportScreen onBack={jest.fn()} onOpenEvent={onOpenEvent} onSeeEvents={onSeeEvents} />
    </AppProviders>,
    { wrapper: GestureHandlerRootView },
  );
  return { ...app, onOpenEvent, onSeeEvents };
}

const press = async (testID: string) => fireEvent.press(await screen.findByTestId(testID));
const openFirst = async () => fireEvent.press((await screen.findAllByTestId("passport-stamp"))[0] as never);

it("shows the stamps with one line about them from three on, and says who sees them", async () => {
  await open(3);
  expect(await screen.findByText("3 evenings, 3 kinds, 3 parts of the city")).toBeOnTheScreen();
  expect(screen.getAllByTestId("passport-stamp").map((tile) => tile.props.accessibilityLabel)).toEqual([
    "Board games at the Lamp Room, Sat 26 Dec 2026, Jubilee Hills",
    "Tea and Verse, Sat 12 Dec 2026, Banjara Hills",
    "Wheel throwing for beginners, Sat 28 Nov 2026, Financial District",
  ]);
  expect(screen.getByText(copy.foot)).toBeOnTheScreen();
  expect(mockTrack.mock.calls).toEqual([["passport_opened", {}]]);
});

it("counts nothing for two, and has a way on with none", async () => {
  await open(2);
  expect(await screen.findAllByTestId("passport-stamp")).toHaveLength(2);
  expect(screen.queryByText(/evenings/)).toBeNull();
  await screen.unmount();
  const app = await open(0);
  await fireEvent.press(await screen.findByLabelText(copy.empty.action));
  expect(app.onSeeEvents).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(copy.foot)).toBeNull();
});

it("opens the event, and offers that only while it has a page", async () => {
  const app = await open(2);
  await openFirst();
  expect(await screen.findByText("Lamp Room Club")).toBeOnTheScreen();
  await press("stamp-open");
  expect(app.onOpenEvent).toHaveBeenCalledWith("ev-1");
  await fireEvent.press(screen.getAllByTestId("passport-stamp")[1] as never);
  expect(await screen.findByTestId("stamp-remove")).toBeOnTheScreen();
  expect(screen.queryByTestId("stamp-open")).toBeNull();
});

it("asks once, removes the evening, and marks the reviews and the hosts to be read again", async () => {
  const app = await open(2, {
    "GET /me/passport": [json(200, { stamps: passportFixture(2) }), json(200, { stamps: passportFixture(2).slice(1) })],
    [REMOVE]: GONE,
  });
  app.queryClient.setQueryData(queryKeys.reviews("ev-1"), {});
  app.queryClient.setQueryData(queryKeys.organiser("o1"), {});
  await openFirst();
  await press("stamp-remove");
  expect(screen.getByText(copy.sheet.ask)).toBeOnTheScreen();
  expect(app.transport.callsTo(REMOVE)).toHaveLength(0);
  await press("stamp-remove-yes");
  await waitFor(() => expect(screen.queryByTestId("stamp-sheet")).toBeNull());
  expect(screen.getAllByTestId("passport-stamp")).toHaveLength(1);
  expect(app.queryClient.getQueryState(queryKeys.reviews("ev-1"))?.isInvalidated).toBe(true);
  expect(app.queryClient.getQueryState(queryKeys.organiser("o1"))?.isInvalidated).toBe(true);
  expect(mockTrack).toHaveBeenCalledWith("stamp_removed", {});
});

it("says where to write when it is refused, and offers another go when it failed", async () => {
  await open(1, { [REMOVE]: [json(500, { error: { code: "server_error", message: "x" } }), refusal] });
  await openFirst();
  await press("stamp-remove");
  await press("stamp-remove-yes");
  expect(await screen.findByText(copy.sheet.failed)).toBeOnTheScreen();
  await press("stamp-remove-yes");
  expect(await screen.findByText(copy.sheet.refused)).toBeOnTheScreen();
  expect(screen.queryByTestId("stamp-remove-yes")).toBeNull();
  expect(screen.getByTestId("passport-stamp")).toBeOnTheScreen();
  expect(mockTrack).not.toHaveBeenCalledWith("stamp_removed", {});
});

it("a second person on the phone never sees the first one's stamps", async () => {
  const app = await open(2, { "POST /auth/sign-out": GONE });
  await screen.findAllByTestId("passport-stamp");
  await act(() => app.deps.session.signOut());
  await waitFor(() => expect(app.queryClient.getQueryData(queryKeys.passport())).toBeUndefined());
});

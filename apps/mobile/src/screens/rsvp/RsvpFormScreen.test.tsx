import { onlineManager } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { eventDetailFixture } from "@/api/eventFixtures";
import { queryKeys } from "@/api/keys";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { rsvp } from "@/copy/rsvp";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { RsvpFormScreen } from "./RsvpFormScreen";

const copy = rsvp.form;
const mockTrack = jest.fn();
jest.mock("@/analytics", () => ({ telemetry: () => ({ start: () => undefined, setConsent: () => undefined, track: mockTrack }) }));

let now: jest.SpyInstance;
beforeEach(() => {
  // The fixture starts at 8 PM IST on 30 Oct.
  now = jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-29T10:00:00.000Z"));
});
afterEach(() => {
  onlineManager.setOnline(true);
  clearTestClients();
  now.mockRestore();
  mockTrack.mockClear();
});

const EVENT = "GET /api/events/ev-1";
const READ = "GET /events/ev-1/rsvp";
const WRITE = "PUT /events/ev-1/rsvp";
/** What the server answers: the choice as it now holds it. */
const saved: RouteReply = (request) => {
  const { share, instagram = null } = JSON.parse(String(request.body));
  return json(200, { rsvp: { shared: share, instagram, passed: true } });
};
const event = (over = {}) => json(200, eventDetailFixture({ id: "ev-1", ticket_url: "https://www.instagram.com/some.host/", ...over }));

async function open(routes: Record<string, RouteReply | RouteReply[]> = {}) {
  const app = await createTestApp({
    me: meFixture(),
    welcomeSeen: true,
    routes: {
      [EVENT]: event(),
      [READ]: json(200, { rsvp: null }),
      [WRITE]: saved,
      "GET /me": json(200, meFixture()),
      "GET /saves": json(200, { saves: [] }),
      ...routes,
    },
  });
  const onBack = jest.fn();
  await render(
    <AppProviders deps={app.deps}>
      <RsvpFormScreen eventId="ev-1" onBack={onBack} onSeeEvents={jest.fn()} />
    </AppProviders>,
  );
  return { ...app, onBack, sent: () => app.transport.callsTo(WRITE).map((call) => JSON.parse(String(call.body))) };
}

it("shows exactly what the host would get, and shares it with the Instagram name typed", async () => {
  const app = await open();
  expect(await screen.findByText(copy.question("Monsoon Collective"))).toBeOnTheScreen();
  expect(screen.getByText("Ananya")).toBeOnTheScreen();
  expect(screen.getByText(copy.number("0123"))).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByTestId("rsvp-instagram"), " @Ananya.K ");
  await fireEvent.press(screen.getByLabelText(copy.share));
  await waitFor(() => expect(app.onBack).toHaveBeenCalled());
  expect(app.sent()).toEqual([{ share: true, instagram: "ananya.k" }]);
  expect(mockTrack).toHaveBeenCalledWith("coming_set", { event_id: "ev-1", coming: true, shared: true });
});

it("don't share sends nothing about the person, even with an Instagram name typed", async () => {
  const app = await open();
  await fireEvent.changeText(await screen.findByTestId("rsvp-instagram"), "not a name");
  await fireEvent.press(screen.getByLabelText(copy.dontShare));
  await waitFor(() => expect(app.onBack).toHaveBeenCalled());
  expect(app.sent()).toEqual([{ share: false }]);
});

it("has the new answer before it goes back, without waiting to read it again", async () => {
  const app = await open({
    [READ]: [json(200, { rsvp: null }), () => new Promise(() => {})],
  });
  let atBack: unknown;
  app.onBack.mockImplementation(() => {
    atBack = app.queryClient.getQueryData(queryKeys.rsvp("ev-1"));
  });
  await fireEvent.press(await screen.findByLabelText(copy.share));
  await waitFor(() => expect(app.onBack).toHaveBeenCalled());
  expect(app.sent()).toEqual([{ share: true }]);
  expect(atBack).toEqual({ rsvp: { shared: true, instagram: null, passed: true } });
});

it("asks for a real Instagram name before sending, and lets it go once changed", async () => {
  const app = await open();
  await fireEvent.changeText(await screen.findByTestId("rsvp-instagram"), "not a name");
  await fireEvent.press(screen.getByLabelText(copy.share));
  expect(await screen.findByText(copy.badHandle)).toBeOnTheScreen();
  expect(app.sent()).toEqual([]);
  await fireEvent.changeText(screen.getByTestId("rsvp-instagram"), "");
  expect(screen.queryByText(copy.badHandle)).toBeNull();
});

it("says so when a no after a bad name does not save", async () => {
  await open({ [WRITE]: json(500, { error: { code: "internal", message: "x" } }) });
  await fireEvent.changeText(await screen.findByTestId("rsvp-instagram"), "not a name");
  await fireEvent.press(screen.getByLabelText(copy.share));
  await fireEvent.press(screen.getByLabelText(copy.dontShare));
  expect(await screen.findByText(rsvp.failed)).toBeOnTheScreen();
  expect(screen.queryByText(copy.badHandle)).toBeNull();
});

it("reads the answer again after a failure, because the server may have saved it", async () => {
  const kept = json(200, { rsvp: { shared: true, instagram: null, passed: false } });
  const app = await open({ [READ]: [json(200, { rsvp: null }), kept], [WRITE]: new Error("reply lost") });
  await fireEvent.press(await screen.findByLabelText(copy.share));
  expect(await screen.findByText(rsvp.failed)).toBeOnTheScreen();
  await waitFor(() => expect(app.queryClient.getQueryData(queryKeys.rsvp("ev-1"))).toMatchObject({ rsvp: { shared: true } }));
});

it("offline: sharing fails now, and the details are not sent later", async () => {
  const app = await open({ [WRITE]: new Error("offline") });
  await screen.findByLabelText(copy.share);
  await act(async () => onlineManager.setOnline(false));
  await fireEvent.press(screen.getByLabelText(copy.share));
  expect(await screen.findByText(rsvp.failed)).toBeOnTheScreen();
  await act(async () => onlineManager.setOnline(true));
  expect(app.sent()).toHaveLength(1);
});

it("starts a change from the Instagram name given before", async () => {
  await open({ [READ]: json(200, { rsvp: { shared: true, instagram: "ananya.k", passed: false } }) });
  expect((await screen.findByTestId("rsvp-instagram")).props.value).toBe("ananya.k");
});

it("says so when it does not save, and stays", async () => {
  const app = await open({ [WRITE]: json(500, { error: { code: "internal", message: "x" } }) });
  await fireEvent.press(await screen.findByLabelText(copy.dontShare));
  expect(await screen.findByText(rsvp.failed)).toBeOnTheScreen();
  expect(app.onBack).not.toHaveBeenCalled();
});

it.each([
  ["it has started", { [EVENT]: event({ starts_at: "2026-10-29T09:00:00.000Z" }) }],
  ["it is booked on a page", { [EVENT]: event({ ticket_url: "https://lu.ma/x" }) }],
])("closed when %s", async (_why, routes) => {
  await open(routes);
  expect(await screen.findByText(copy.closed)).toBeOnTheScreen();
  expect(screen.queryByTestId("rsvp-share")).toBeNull();
});

it("closed when the server says so", async () => {
  await open({ [WRITE]: json(409, { error: { code: "outside_window", message: "x" } }) });
  await fireEvent.press(await screen.findByLabelText(copy.dontShare));
  expect(await screen.findByText(copy.closed)).toBeOnTheScreen();
});

it("gone when the event is", async () => {
  await open({ [READ]: json(404, { error: { code: "not_found", message: "x" } }) });
  expect(await screen.findByText(copy.gone)).toBeOnTheScreen();
});

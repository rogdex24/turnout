import { onlineManager } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { rsvp as copy } from "@/copy/rsvp";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { RsvpAction } from "./RsvpAction";

const mockNavigate = jest.fn();
const mockTrack = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ navigate: mockNavigate }) }));
jest.mock("@/analytics", () => ({ telemetry: () => ({ start: () => undefined, setConsent: () => undefined, track: mockTrack }) }));

afterEach(() => {
  onlineManager.setOnline(true);
  clearTestClients();
  mockNavigate.mockClear();
  mockTrack.mockClear();
});

const PATH = "/events/ev-1/rsvp";
const HOST = "Terrace Sessions";
const NO_CONTENT = { status: 204, text: "", retryAfter: null };
const answer = (over: object = {}) => json(200, { rsvp: { shared: false, instagram: null, passed: false, ...over } });

async function open(routes: Record<string, RouteReply | RouteReply[]>, { signedIn = true } = {}) {
  const app = await createTestApp({ ...(signedIn ? { me: meFixture() } : {}), welcomeSeen: true, routes });
  const onMessage = jest.fn();
  await render(
    <AppProviders deps={app.deps}>
      <RsvpAction eventId="ev-1" app="instagram" host={HOST} onMessage={onMessage} />
    </AppProviders>,
  );
  return { ...app, onMessage };
}

it("asks first, and opens the form", async () => {
  await open({ [`GET ${PATH}`]: json(200, { rsvp: null }) });
  await fireEvent.press(await screen.findByLabelText(copy.action));
  expect(mockNavigate).toHaveBeenCalledWith("/event/ev-1/coming");
  expect(screen.queryByTestId("event-message-host")).toBeNull();
});

it("then says what the host gets, that it is no booking, and how to reach them", async () => {
  const app = await open({ [`GET ${PATH}`]: answer() });
  expect(await screen.findByText(copy.coming)).toBeOnTheScreen();
  expect(screen.getByText(copy.notShared(HOST, "instagram"))).toBeOnTheScreen();
  expect(screen.getByText(copy.notBooked(HOST))).toBeOnTheScreen();
  await fireEvent.press(screen.getByLabelText(copy.openLabel("instagram", HOST)));
  expect(app.onMessage).toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText(copy.change));
  expect(mockNavigate).toHaveBeenCalledWith("/event/ev-1/coming");
});

it.each([
  [{ shared: true }, copy.shared(HOST)],
  [{ shared: true, passed: true }, copy.passed(HOST)],
  // Taken back after our team passed it on: the host still has it, so that is what it says.
  [{ shared: false, passed: true }, copy.passed(HOST)],
])("%j", async (over, line) => {
  await open({ [`GET ${PATH}`]: answer(over) });
  expect(await screen.findByText(line)).toBeOnTheScreen();
});

it("takes it back", async () => {
  const app = await open({ [`GET ${PATH}`]: [answer(), json(200, { rsvp: null })], [`DELETE ${PATH}`]: NO_CONTENT });
  await fireEvent.press(await screen.findByLabelText(copy.undo));
  expect(await screen.findByLabelText(copy.action)).toBeOnTheScreen();
  await waitFor(() => expect(app.transport.callsTo(`DELETE ${PATH}`)).toHaveLength(1));
  expect(mockTrack).toHaveBeenLastCalledWith("coming_set", { event_id: "ev-1", coming: false, shared: false });
});

it("still says they are on the list until the server has it, then clears an old failure on the way to the form", async () => {
  let fail = (_: Error) => {};
  await open({ [`GET ${PATH}`]: answer(), [`DELETE ${PATH}`]: () => new Promise<Error>((resolve) => (fail = resolve)) });
  await fireEvent.press(await screen.findByLabelText(copy.undo));
  await waitFor(() => expect(screen.getByLabelText(copy.undo)).toBeDisabled());
  expect(screen.getByText(copy.coming)).toBeOnTheScreen();
  await act(async () => fail(new Error("offline")));
  expect(await screen.findByText(copy.failed)).toBeOnTheScreen();
  await fireEvent.press(screen.getByLabelText(copy.change));
  await waitFor(() => expect(screen.queryByText(copy.failed)).toBeNull());
});

it("offline: taking it back fails now, and is not sent later", async () => {
  const app = await open({ [`GET ${PATH}`]: answer(), [`DELETE ${PATH}`]: new Error("offline") });
  await screen.findByLabelText(copy.undo);
  await act(async () => onlineManager.setOnline(false));
  await fireEvent.press(screen.getByLabelText(copy.undo));
  expect(await screen.findByText(copy.failed)).toBeOnTheScreen();
  expect(screen.getByText(copy.coming)).toBeOnTheScreen();
  await act(async () => onlineManager.setOnline(true));
  expect(app.transport.callsTo(`DELETE ${PATH}`)).toHaveLength(1);
});

it("without sharing, a WhatsApp chat still shows the host the number, so the page says so", () => {
  expect(copy.notShared(HOST, "whatsapp")).toContain("they can see your number");
  expect(copy.notShared(HOST, "instagram")).not.toContain("number");
});

it("puts the answer back and says so when taking it back does not save", async () => {
  await open({ [`GET ${PATH}`]: answer(), [`DELETE ${PATH}`]: json(500, { error: { code: "internal", message: "x" } }) });
  await fireEvent.press(await screen.findByLabelText(copy.undo));
  expect(await screen.findByText(copy.failed)).toBeOnTheScreen();
  expect(screen.getByText(copy.coming)).toBeOnTheScreen();
});

it("signed out: the way to the host is still there, and the server is not asked", async () => {
  const app = await open({}, { signedIn: false });
  await fireEvent.press(await screen.findByTestId("event-message-host"));
  expect(app.onMessage).toHaveBeenCalled();
  expect(screen.queryByTestId("event-coming")).toBeNull();
  expect(app.transport.callsTo(`GET ${PATH}`)).toHaveLength(0);
});

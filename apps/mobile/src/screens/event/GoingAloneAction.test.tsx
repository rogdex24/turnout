import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Animated } from "react-native";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { goingAlone as copy } from "@/copy/goingAlone";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { GoingAloneAction, GoingAloneActionView } from "./GoingAloneAction";

const mockTrack = jest.fn();
jest.mock("@/analytics", () => ({ telemetry: () => ({ start: () => undefined, setConsent: () => undefined, track: mockTrack }) }));

afterEach(() => {
  clearTestClients();
  mockTrack.mockClear();
});

const NO_CONTENT = { status: 204, text: "", retryAfter: null };
const PATH = "/events/ev-1/going-alone";

/** A server that keeps the mark: PUT and DELETE change what GET answers. */
function server() {
  let mark: { mine: true; tellHost: boolean } | null = null;
  return {
    [`GET ${PATH}`]: () => json(200, { goingAlone: mark }),
    [`PUT ${PATH}`]: (request: { body?: unknown }) => {
      mark = { mine: true, tellHost: (JSON.parse(String(request.body)) as { tellHost: boolean }).tellHost };
      return NO_CONTENT;
    },
    [`DELETE ${PATH}`]: () => {
      mark = null;
      return NO_CONTENT;
    },
  } satisfies Record<string, RouteReply>;
}

async function open(routes: Record<string, RouteReply | RouteReply[]>, { count = 0, signedIn = true } = {}) {
  const app = await createTestApp({ ...(signedIn ? { me: meFixture() } : {}), welcomeSeen: true, routes });
  await render(
    <AppProviders deps={app.deps}>
      <GoingAloneAction eventId="ev-1" count={count} started={false} />
    </AppProviders>,
  );
  return app;
}

it("marks going alone, sets tell host, and takes it back in one tap", async () => {
  const app = await open(server());
  await fireEvent.press(await screen.findByLabelText(copy.action));
  expect(await screen.findByText(copy.marked)).toBeOnTheScreen();
  expect(app.transport.callsTo(`PUT ${PATH}`)[0]?.body).toBe(JSON.stringify({ tellHost: false }));

  await fireEvent(screen.getByTestId("going-alone-tell-host"), "valueChange", true);
  await waitFor(() => expect(app.transport.callsTo(`PUT ${PATH}`)[1]?.body).toBe(JSON.stringify({ tellHost: true })));
  expect(mockTrack).toHaveBeenLastCalledWith("going_alone_set", { event_id: "ev-1", going: true, tell_host: true });

  await fireEvent.press(screen.getByLabelText(copy.undo));
  expect(await screen.findByLabelText(copy.action)).toBeOnTheScreen();
  expect(app.transport.callsTo(`DELETE ${PATH}`)).toHaveLength(1);
});

it("puts the mark back and says so when the save fails", async () => {
  await open({
    [`GET ${PATH}`]: json(200, { goingAlone: null }),
    [`PUT ${PATH}`]: json(500, { error: { code: "internal", message: "x" } }),
  });
  await fireEvent.press(await screen.findByLabelText(copy.action));
  expect(await screen.findByText(copy.failed)).toBeOnTheScreen();
  expect(screen.getByLabelText(copy.action)).toBeOnTheScreen();
});

it("signed out: shows only the count and asks the server nothing", async () => {
  const app = await open({}, { count: 3, signedIn: false });
  expect(await screen.findByText(copy.count(3))).toBeOnTheScreen();
  expect(screen.queryByLabelText(copy.action)).toBeNull();
  expect(app.transport.callsTo(`GET ${PATH}`)).toHaveLength(0);
});

describe("GoingAloneActionView", () => {
  const noop = () => undefined;

  it("shows nothing with no count and no control", async () => {
    await render(<GoingAloneActionView count={0} mine={undefined} started={false} onChange={noop} />);
    expect(screen.queryByTestId("going-alone-action")).toBeNull();
  });

  it("offers no new mark once the event has started, but keeps an existing one", async () => {
    const { rerender } = await render(<GoingAloneActionView count={0} mine={null} started onChange={noop} />);
    expect(screen.queryByTestId("going-alone-action")).toBeNull();
    await rerender(<GoingAloneActionView count={2} mine={{ tellHost: true }} started onChange={noop} />);
    expect(screen.getByText(copy.count(2))).toBeOnTheScreen();
    expect(screen.getByLabelText(copy.undo)).toBeOnTheScreen();
  });

  it("fades from the offer to the mark, and leaves the switch alone when it changes", async () => {
    const timing = jest.spyOn(Animated, "timing");
    const { rerender } = await render(<GoingAloneActionView count={0} mine={null} started={false} onChange={noop} />);
    expect(timing).not.toHaveBeenCalled();
    await rerender(<GoingAloneActionView count={0} mine={{ tellHost: false }} started={false} onChange={noop} />);
    expect(timing).toHaveBeenCalledTimes(1);
    const toggle = screen.getByTestId("going-alone-tell-host");
    await rerender(<GoingAloneActionView count={0} mine={{ tellHost: true }} started={false} onChange={noop} />);
    expect(screen.getByTestId("going-alone-tell-host")).toBe(toggle);
    expect(timing).toHaveBeenCalledTimes(1);
    timing.mockRestore();
  });
});

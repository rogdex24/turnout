import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Animated } from "react-native";
import { makeMutable } from "react-native-reanimated";
import { askBooked } from "@/api/booking";
import { queryKeys } from "@/api/keys";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { booking as copy } from "@/copy/booking";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { BookingAnswer, BookingAnswerView } from "./BookingAnswer";
import { EventPageContext } from "./page";

afterEach(clearTestClients);

const PATH = "/events/ev-1/booking";

/** A server that keeps the answer: PUT changes what GET says. */
function server(state: "none" | "ask" | "booked") {
  return {
    [`GET ${PATH}`]: () => json(200, { state }),
    [`PUT ${PATH}`]: (request: { body?: unknown }) => {
      state = (JSON.parse(String(request.body)) as { booked: boolean }).booked ? "booked" : "none";
      return { status: 204, text: "", retryAfter: null };
    },
  } satisfies Record<string, RouteReply>;
}

async function open(routes: Record<string, RouteReply | RouteReply[]>, { signedIn = true } = {}) {
  const app = await createTestApp({ ...(signedIn ? { me: meFixture() } : {}), welcomeSeen: true, routes });
  await render(
    <AppProviders deps={app.deps}>
      <BookingAnswer eventId="ev-1" />
    </AppProviders>,
  );
  return app;
}

it("saves a yes, and takes it back", async () => {
  const app = await open(server("ask"));
  await fireEvent.press(await screen.findByLabelText(copy.yes));
  expect(await screen.findByText(copy.booked)).toBeOnTheScreen();
  expect(app.transport.callsTo(`PUT ${PATH}`)[0]?.body).toBe(JSON.stringify({ booked: true }));

  await fireEvent.press(screen.getByLabelText(copy.undo));
  await waitFor(() => expect(screen.queryByTestId("booking-answer")).toBeNull());
  expect(app.transport.callsTo(`PUT ${PATH}`)[1]?.body).toBe(JSON.stringify({ booked: false }));
});

it("goes away after Not yet, and asks again after the next visit to the booking page", async () => {
  const app = await open(server("ask"));
  await fireEvent.press(await screen.findByLabelText(copy.notYet));
  await waitFor(() => expect(screen.queryByTestId("booking-answer")).toBeNull());
  await act(() => askBooked(app.deps.api, app.queryClient, "ev-1"));
  expect(await screen.findByText(copy.question)).toBeOnTheScreen();
});

it("does not ask again someone who said they booked", async () => {
  const app = await open(server("booked"));
  expect(await screen.findByText(copy.booked)).toBeOnTheScreen();
  await act(() => askBooked(app.deps.api, app.queryClient, "ev-1"));
  expect(screen.queryByText(copy.question)).toBeNull();
});

it("waits for a slow first read before asking, so a yes given earlier stands", async () => {
  let answer: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const app = await open({
    [`GET ${PATH}`]: async () => {
      await held;
      return json(200, { state: "booked" });
    },
  });
  const asked = askBooked(app.deps.api, app.queryClient, "ev-1");
  await act(async () => answer());
  await act(() => asked);
  expect(await screen.findByText(copy.booked)).toBeOnTheScreen();
  expect(screen.queryByText(copy.question)).toBeNull();
});

it("keeps the question when a read that began before the tap answers late", async () => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const late = async () => {
    await held;
    return json(200, { state: "none" });
  };
  const app = await open({ [`GET ${PATH}`]: [json(200, { state: "none" }), late] });
  await waitFor(() => expect(app.queryClient.getQueryData(queryKeys.booking("ev-1"))).toEqual({ state: "none" }));
  await act(async () => void app.queryClient.invalidateQueries({ queryKey: queryKeys.booking("ev-1") }));
  await waitFor(() => expect(app.transport.callsTo(`GET ${PATH}`)).toHaveLength(2));
  await act(() => askBooked(app.deps.api, app.queryClient, "ev-1"));
  await act(async () => {
    release();
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
  expect(screen.getByText(copy.question)).toBeOnTheScreen();
});

it("puts the question back and says so when the answer does not save", async () => {
  await open({ ...server("ask"), [`PUT ${PATH}`]: json(500, { error: { code: "internal", message: "x" } }) });
  await fireEvent.press(await screen.findByLabelText(copy.yes));
  expect(await screen.findByText(copy.failed)).toBeOnTheScreen();
  expect(screen.getByText(copy.question)).toBeOnTheScreen();
});

it("signed out: asks neither the person nor the server", async () => {
  const app = await open({}, { signedIn: false });
  await act(() => askBooked(app.deps.api, app.queryClient, "ev-1"));
  expect(screen.queryByTestId("booking-answer")).toBeNull();
  expect(app.transport.callsTo(`GET ${PATH}`)).toHaveLength(0);
});

it("fades between the question and the answer, and the line that it did not save", async () => {
  const timing = jest.spyOn(Animated, "timing");
  const view = (props: Partial<Parameters<typeof BookingAnswerView>[0]>) => (
    <BookingAnswerView state="ask" onAnswer={() => undefined} {...props} />
  );
  await render(view({}));
  expect(timing).not.toHaveBeenCalled();
  await screen.rerender(view({ failed: true }));
  expect(timing).toHaveBeenCalledTimes(1);
  await screen.rerender(view({ state: "booked" }));
  expect(screen.getByText(copy.booked)).toBeOnTheScreen();
  expect(timing).toHaveBeenCalledTimes(2);
  timing.mockRestore();
});

it("sends the page's light out once for a yes given now, and not for one given before", async () => {
  const wash = jest.fn();
  const page = (state: Parameters<typeof BookingAnswerView>[0]["state"]) => (
    <EventPageContext value={{ scroll: makeMutable(0), ended: makeMutable(false), content: { current: null }, wash }}>
      <BookingAnswerView state={state} onAnswer={() => undefined} />
    </EventPageContext>
  );
  await render(page("none"));
  await screen.rerender(page("booked"));
  expect(screen.getByTestId("booking-stamp", { includeHiddenElements: true })).toBeOnTheScreen();
  expect(wash).not.toHaveBeenCalled();
  await screen.rerender(page("ask"));
  await screen.rerender(page("booked"));
  await screen.rerender(page("booked"));
  expect(wash).toHaveBeenCalledTimes(1);
});

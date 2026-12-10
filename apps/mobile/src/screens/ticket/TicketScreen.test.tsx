import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { queryKeys } from "@/api/keys";
import { notePickOrigin } from "@/api/pendingPick";
import { deletePickedFile } from "@/api/pickedFiles";
import { PREF_KEYS, ticketAsked } from "@/api/prefs";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { common } from "@/copy/common";
import { ticket as copy } from "@/copy/ticket";
import { memberShowFixture, PLANS } from "@/model/planFixtures";
import type { PickedTicket } from "@/model/ticketFile";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture, type TestApp } from "@/providers/testing";
import { askNotifications } from "./askNotifications";
import { TicketScreen } from "./TicketScreen";
import { chooseTicket, readTicket } from "./ticketPicker";

jest.mock("./ticketPicker", () => ({
  chooseTicket: jest.fn(),
  readTicket: jest.fn(),
  ticketFromAsset: jest.requireActual("./ticketPicker").ticketFromAsset,
}));
const mockPending = jest.fn(async (): Promise<unknown> => null);
jest.mock("expo-image-picker", () => ({ getPendingResultAsync: () => mockPending() }));
jest.mock("./askNotifications", () => ({ askNotifications: jest.fn() }));
jest.mock("@/api/pickedFiles", () => ({ deletePickedFile: jest.fn() }));

const choose = jest.mocked(chooseTicket);
const read = jest.mocked(readTicket);
const ask = jest.mocked(askNotifications);
const deleteFile = jest.mocked(deletePickedFile);

const shot: PickedTicket = { uri: "file:///cache/shot.png", name: "shot.png", mime: "image/png", bytes: 120_000 };

beforeEach(() => {
  choose.mockReset();
  read.mockReset().mockResolvedValue(new Blob(["png"]));
  ask.mockReset().mockResolvedValue(true);
  deleteFile.mockReset();
});
afterEach(() => clearTestClients());

async function open(
  plan: (typeof PLANS)[keyof typeof PLANS],
  routes: Record<string, RouteReply | RouteReply[]> = {},
  before?: (app: TestApp) => void,
) {
  const handlers = { onBack: jest.fn(), onLater: jest.fn(), onDone: jest.fn(), onPlan: jest.fn() };
  const app = await createTestApp({
    me: meFixture(),
    welcomeSeen: true,
    routes: {
      [`GET /plans/${plan.id}`]: json(200, plan),
      "GET /shows/monsoon-theory": json(200, memberShowFixture()),
      ...routes,
    },
  });
  before?.(app);
  await render(
    <AppProviders deps={app.deps}>
      <TicketScreen planId={plan.id} {...handlers} />
    </AppProviders>,
  );
  return { ...app, ...handlers };
}

async function pickAndSend() {
  choose.mockResolvedValue(shot);
  await fireEvent.press(await screen.findByTestId("ticket-choose"));
  await fireEvent.press(await screen.findByTestId("ticket-send"));
}

describe("TicketScreen", () => {
  it("asks for the screenshot, and keeps the page honest about what it needs", async () => {
    await open(PLANS.needs_ticket);
    expect(await screen.findByText(copy.add.title.screenshot)).toBeOnTheScreen();
    expect(screen.getByText(copy.add.emptyTitle)).toBeOnTheScreen();
    expect(screen.getByText(copy.deleted)).toBeOnTheScreen();
    for (const line of copy.add.shows) expect(screen.getByText(line)).toBeOnTheScreen();
  });

  it("sends the chosen file as the body, with progress, and moves to checking", async () => {
    const plan = PLANS.needs_ticket;
    const checking = { ...PLANS.checking_ticket, id: plan.id };
    const app = await open(plan, {
      [`PUT /plans/${plan.id}/ticket`]: (request) => {
        request.onProgress?.(50, 100);
        return json(200, checking);
      },
    });
    await pickAndSend();
    expect(await screen.findByText(copy.checking.title)).toBeOnTheScreen();
    const [call] = app.transport.callsTo(`PUT /plans/${plan.id}/ticket`) as unknown as { body: unknown }[];
    expect(call?.body).toBeInstanceOf(Blob);
    expect(app.queryClient.getQueryData(queryKeys.planDetail(plan.id))).toEqual(checking);
  });

  it("deletes the picked file once it is up, and keeps it while the server refuses it", async () => {
    const plan = PLANS.needs_ticket;
    const checking = { ...PLANS.checking_ticket, id: plan.id };
    await open(plan, {
      [`PUT /plans/${plan.id}/ticket`]: [json(400, { error: { code: "bad_ticket", message: "x" } }), json(200, checking)],
    });
    await pickAndSend();
    await screen.findByText(copy.problems.bad_ticket);
    expect(deleteFile).not.toHaveBeenCalled();
    const other = { ...shot, uri: "file:///cache/other.png", name: "other.png" };
    choose.mockResolvedValue(other);
    await fireEvent.press(screen.getByTestId("ticket-another"));
    await fireEvent.press(await screen.findByTestId("ticket-send"));
    expect(await screen.findByText(copy.checking.title)).toBeOnTheScreen();
    expect(deleteFile).toHaveBeenCalledTimes(1);
    expect(deleteFile).toHaveBeenCalledWith(other.uri);
  });

  it("asks about notifications once, after the first ticket, and only asks the system when told yes", async () => {
    const plan = PLANS.needs_ticket;
    const app = await open(plan, { [`PUT /plans/${plan.id}/ticket`]: json(200, { ...PLANS.checking_ticket, id: plan.id }) });
    await pickAndSend();
    expect(await screen.findByText(copy.notify.title)).toBeOnTheScreen();
    expect(ask).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("ticket-notify-on"));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(copy.notify.title)).toBeNull();
    expect(ticketAsked(app.prefs)).toBe(true);
  });

  it("does not ask again after a first answer of not now", async () => {
    const plan = PLANS.needs_ticket;
    const app = await open(plan, { [`PUT /plans/${plan.id}/ticket`]: json(200, { ...PLANS.checking_ticket, id: plan.id }) });
    app.prefs.set("ticketAsked", "1");
    await pickAndSend();
    await screen.findByText(copy.checking.title);
    expect(screen.queryByText(copy.notify.title)).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });

  it("refuses a PDF for BookMyShow before anything is sent", async () => {
    const plan = PLANS.needs_ticket;
    const app = await open(plan);
    choose.mockResolvedValue({ ...shot, name: "ticket.pdf", mime: "application/pdf" });
    await fireEvent.press(await screen.findByTestId("ticket-choose"));
    expect(await screen.findByText(copy.problems.screenshot_required)).toBeOnTheScreen();
    expect(screen.getByTestId("ticket-send").props.accessibilityState).toMatchObject({ disabled: true });
    expect(app.transport.callsTo(`PUT /plans/${plan.id}/ticket`)).toHaveLength(0);
  });

  it("takes a PDF for a seller that allows one", async () => {
    const plan = PLANS.needs_ticket;
    await open(plan, { "GET /shows/monsoon-theory": json(200, memberShowFixture({ proofKind: "screenshot_or_pdf" })) });
    await screen.findByText(copy.add.title.screenshot_or_pdf);
    choose.mockResolvedValue({ ...shot, name: "ticket.pdf", mime: "application/pdf" });
    await fireEvent.press(await screen.findByTestId("ticket-choose"));
    expect(screen.queryByTestId("ticket-problem")).toBeNull();
    expect(screen.getByTestId("ticket-send").props.accessibilityState).toMatchObject({ disabled: false });
  });

  it("opens the picker within a moment when the show's answer never comes, with the stricter rule", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate"] });
    try {
      await open(PLANS.needs_ticket, { "GET /shows/monsoon-theory": () => new Promise(() => {}) });
      choose.mockResolvedValue(null);
      await fireEvent.press(await screen.findByTestId("ticket-choose"));
      await act(() => jest.advanceTimersByTimeAsync(2_000));
      expect(choose).toHaveBeenCalledWith("screenshot");
    } finally {
      jest.useRealTimers();
    }
  });

  it("says when the picker could not open, and says nothing when it was closed", async () => {
    await open(PLANS.needs_ticket);
    await screen.findByText(copy.add.title.screenshot);
    choose.mockResolvedValue(null);
    await fireEvent.press(screen.getByTestId("ticket-choose"));
    expect(screen.queryByTestId("ticket-problem")).toBeNull();
    choose.mockRejectedValue(new Error("no activity"));
    await fireEvent.press(screen.getByTestId("ticket-choose"));
    expect(await screen.findByText(copy.problems.picker_failed)).toBeOnTheScreen();
  });

  it("takes back a screenshot Android chose while it recreated the app, and keeps it ready to send", async () => {
    const plan = PLANS.needs_ticket;
    mockPending.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: shot.uri, fileName: shot.name, mimeType: shot.mime, fileSize: shot.bytes, width: 1, height: 1 }],
    });
    const app = await open(plan, {}, ({ prefs }) => notePickOrigin(prefs, { screen: "ticket", planId: plan.id }));
    expect(await screen.findByText(shot.name as string)).toBeOnTheScreen();
    expect(screen.getByTestId("ticket-send").props.accessibilityState).toMatchObject({ disabled: false });
    expect(app.prefs.getString(PREF_KEYS.pickOrigin)).toBeUndefined();
  });

  it("keeps the chosen file when the server refuses it, and lets another be chosen", async () => {
    const plan = PLANS.needs_ticket;
    await open(plan, {
      [`PUT /plans/${plan.id}/ticket`]: json(400, { error: { code: "bad_ticket", message: "Not a picture." } }),
    });
    await pickAndSend();
    expect(await screen.findByText(copy.problems.bad_ticket)).toBeOnTheScreen();
    expect(screen.getByTestId("ticket-file")).toBeOnTheScreen();
    choose.mockResolvedValue({ ...shot, name: "other.png" });
    await fireEvent.press(screen.getByTestId("ticket-another"));
    await waitFor(() => expect(screen.queryByTestId("ticket-problem")).toBeNull());
    expect(screen.getByLabelText(copy.add.chosenLabel("other.png"))).toBeOnTheScreen();
  });

  it("lets the same proof be sent after Retry-After elapses", async () => {
    jest.useFakeTimers();
    try {
      const plan = PLANS.needs_ticket;
      const path = `PUT /plans/${plan.id}/ticket`;
      const app = await open(plan, {
        [path]: [
          json(429, { error: { code: "rate_limited", message: "Wait" } }, "10"),
          json(200, { ...PLANS.checking_ticket, id: plan.id }),
        ],
      });
      await pickAndSend();
      expect(await screen.findByText(copy.problems.rate_limited)).toBeOnTheScreen();
      expect(screen.getByTestId("ticket-send")).toBeDisabled();
      await act(async () => jest.advanceTimersByTime(11_000));
      expect(screen.getByTestId("ticket-send")).toBeEnabled();
      expect(screen.getByLabelText(copy.add.chosenLabel("shot.png"))).toBeOnTheScreen();
      await fireEvent.press(screen.getByTestId("ticket-send"));
      expect(await screen.findByText(copy.checking.title)).toBeOnTheScreen();
      expect(app.transport.callsTo(path)).toHaveLength(2);
      expect(choose).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it("keeps the file through an offline spell and says so", async () => {
    const plan = PLANS.needs_ticket;
    const app = await open(plan, { [`PUT /plans/${plan.id}/ticket`]: new Error("offline") });
    await pickAndSend();
    expect(await screen.findByText(copy.problems.offline)).toBeOnTheScreen();
    expect(screen.getByTestId("ticket-file")).toBeOnTheScreen();
    expect(app.deps.connectivity.isOffline()).toBe(true);
    // Send waits for the connection; the file is not lost.
    expect(screen.getByTestId("ticket-send").props.accessibilityState).toMatchObject({ disabled: true });
    await act(async () => app.deps.connectivity.report(true));
    expect(screen.getByTestId("ticket-send").props.accessibilityState).toMatchObject({ disabled: false });
  });

  it("shows the waiting page for a ticket in the check, with nothing to do but Done", async () => {
    const app = await open(PLANS.checking_ticket);
    expect(await screen.findByText(copy.checking.body)).toBeOnTheScreen();
    expect(screen.getByText(copy.deleted)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("ticket-done"));
    expect(app.onDone).toHaveBeenCalled();
  });

  it("gives the reason for a ticket that was turned down, in plain words, and offers another", async () => {
    await open({ ...PLANS.ticket_rejected, ticket: { state: "rejected", rejectReason: "wrong_date" } });
    expect(await screen.findByText(copy.rejected.title)).toBeOnTheScreen();
    expect(screen.getByText(copy.rejected.reasons.wrong_date)).toBeOnTheScreen();
    expect(screen.getByText(copy.rejected.choose)).toBeOnTheScreen();
  });

  it("leaves for the plan page when the ticket is already accepted", async () => {
    const app = await open(PLANS.finding_group);
    await waitFor(() => expect(app.onPlan).toHaveBeenCalled());
  });

  it("goes back from I'll do it later without sending", async () => {
    const app = await open(PLANS.needs_ticket);
    await fireEvent.press(await screen.findByTestId("ticket-later"));
    expect(app.onLater).toHaveBeenCalled();
  });

  it("offers a retry when the plan cannot be loaded", async () => {
    const plan = PLANS.needs_ticket;
    const app = await open(plan, { [`GET /plans/${plan.id}`]: json(400, { error: { code: "bad_request", message: "No." } }) });
    app.queryClient.setQueryDefaults(queryKeys.planDetail(plan.id), { retry: false });
    await act(() => app.queryClient.invalidateQueries({ queryKey: queryKeys.planDetail(plan.id) }));
    expect(await screen.findByText(common.errorGeneric)).toBeOnTheScreen();
    app.transport.set(`GET /plans/${plan.id}`, json(200, plan));
    await fireEvent.press(screen.getByText(common.retry));
    expect(await screen.findByText(copy.add.title.screenshot)).toBeOnTheScreen();
  });
});

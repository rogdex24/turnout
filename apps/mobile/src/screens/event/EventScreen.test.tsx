import { dehydrate } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { openBrowserAsync } from "expo-web-browser";
import { Linking, Platform, Share } from "react-native";
import { savedFromEvent } from "@/api/activity";
import { eventDetailFixture, eventFixture, eventPage } from "@/api/eventFixtures";
import { queryKeys } from "@/api/keys";
import { CACHE_STORE_KEY, cacheBuster, createCachePersister, dehydrateOptions } from "@/api/persister";
import { memoryKv } from "@/api/prefs";
import { clearTestClients, json, type RouteReply, testQueryClient } from "@/api/testing";
import { booking as bookingCopy } from "@/copy/booking";
import { common } from "@/copy/common";
import { event as copy } from "@/copy/event";
import { goingAlone as goingAloneCopy } from "@/copy/goingAlone";
import { holiday } from "@/copy/holiday";
import { leave as leaveCopy } from "@/copy/leave";
import { review as reviewCopy } from "@/copy/review";
import { rsvp as rsvpCopy } from "@/copy/rsvp";
import { formatEventWhen } from "@/model/eventTime";
import { eventReviewsFixture, myReviewFixture } from "@/model/reviewFixtures";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture, TEST_USER, type TestApp, type TestAppOptions } from "@/providers/testing";
import { SAMPLE_CONFIG } from "../notice/fixtures";
import { EventScreen } from "./EventScreen";

const mockTrack = jest.fn();
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useIsFocused: () => true, useRouter: () => ({ push: mockPush }) }));
jest.mock("@/analytics", () => ({ telemetry: () => ({ start: () => undefined, setConsent: () => undefined, track: mockTrack }) }));

const openTab = jest.mocked(openBrowserAsync);
const TAG = "utm_source=turnout&utm_medium=referral";
let openURL: jest.SpyInstance;
let now: jest.SpyInstance;
/** The fixture starts at 8 PM IST on 30 Oct; the page is opened the day before unless a test moves the clock. */
const BEFORE_START = Date.parse("2026-10-29T10:00:00.000Z");
beforeEach(() => {
  openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  now = jest.spyOn(Date, "now").mockReturnValue(BEFORE_START);
});

afterEach(() => {
  clearTestClients();
  openURL.mockRestore();
  openTab.mockClear();
  now.mockRestore();
  mockTrack.mockClear();
});

const NO_CONTENT = { status: 204, text: "", retryAfter: null };

/** Time for a question that should not be there to show up. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));

async function open(
  routes: Record<string, RouteReply | RouteReply[]> = {},
  {
    cacheStore,
    before,
    from = "home",
    changed,
  }: Pick<TestAppOptions, "cacheStore"> & { before?: (app: TestApp) => void; from?: "home" | "notice"; changed?: boolean } = {},
) {
  const eventId = "monsoon-theory";
  const onBack = jest.fn();
  const onSeeEvents = jest.fn();
  const onOpenHost = jest.fn();
  const app = await createTestApp({
    me: meFixture({ handle: { state: "approved" } }),
    welcomeSeen: true,
    cacheStore,
    routes: {
      [`GET /api/events/${eventId}`]: json(200, eventDetailFixture()),
      "GET /saves": json(200, { saves: [] }),
      "GET /follows": json(200, { follows: [] }),
      "GET /config": json(200, SAMPLE_CONFIG),
      [`GET /events/${eventId}/reviews`]: json(200, eventReviewsFixture()),
      [`GET /events/${eventId}/going-alone`]: json(200, { goingAlone: null }),
      [`GET /events/${eventId}/booking`]: json(200, { state: "none" }),
      [`POST /events/${eventId}/click`]: NO_CONTENT,
      [`PUT /events/${eventId}/save`]: NO_CONTENT,
      ...routes,
    },
  });
  before?.(app);
  await render(
    <AppProviders deps={app.deps}>
      <EventScreen eventId={eventId} from={from} changed={changed} onBack={onBack} onSeeEvents={onSeeEvents} onOpenHost={onOpenHost} />
    </AppProviders>,
  );
  return { ...app, onBack, onSeeEvents, onOpenHost, eventId };
}

/** What Share has always sent. */
const LINK_MESSAGE = copy.shareMessage(
  "The Monsoon Theory",
  formatEventWhen("2026-10-30T20:00:00+05:30"),
  "https://go.example.com/e/monsoon-theory",
);
const DETAIL = "GET /api/events/monsoon-theory";

/** A reply that waits until the test lets it go. */
function held(reply: ReturnType<typeof json>) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { reply: () => gate.then(() => reply), release: () => release() };
}

/** Home's list as the phone holds it, with the event in it. */
const LIST = { pages: [eventPage([eventFixture()])], pageParams: [null] };
const listed = (app: TestApp) => void app.queryClient.setQueryData(queryKeys.eventsList({}), LIST);
const views = () => mockTrack.mock.calls.filter(([name]) => name === "event_viewed");

describe("EventScreen", () => {
  it("loads the show by its public id with no token, and shows it", async () => {
    const app = await open();
    expect(await screen.findByTestId("event-ticket")).toBeOnTheScreen();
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
    expect(screen.getByTestId("event-loading")).toBeOnTheScreen();
    await act(async () => release());
    expect(await screen.findByTestId("event-ticket")).toBeOnTheScreen();
  });

  it("opens the ticket and the listing in the browser tab, marked as coming from us", async () => {
    await open();
    await fireEvent.press(await screen.findByTestId("event-book"));
    expect(openTab).toHaveBeenLastCalledWith(`https://example.com/tickets/monsoon-theory?${TAG}`);
    await fireEvent.press(screen.getByTestId("event-source"));
    expect(openTab).toHaveBeenLastCalledWith(`https://example.com/source/monsoon-theory?${TAG}`);
    expect(openURL).not.toHaveBeenCalled();
  });

  it("opens the phone's map app from Directions, and a web map when there is none", async () => {
    await open();
    expect(await screen.findByTestId("metro-station")).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("event-directions"));
    expect(openURL).toHaveBeenCalledWith("https://maps.apple.com/?ll=17.44,78.38&q=Phoenix%20Arena");
    expect(openTab).not.toHaveBeenCalled();
    openURL.mockRejectedValue(new Error("no app"));
    await fireEvent.press(screen.getByTestId("event-directions"));
    await waitFor(() =>
      expect(openTab).toHaveBeenCalledWith(expect.stringContaining("https://www.google.com/maps/search/?api=1&query=17.44%2C78.38")),
    );
  });

  describe("on a day of a holiday break", () => {
    const on = (over: Parameters<typeof eventDetailFixture>[0] = {}) => ({
      [DETAIL]: json(200, eventDetailFixture({ starts_at: null, starts_at_local: "2027-01-15T20:00:00+05:30", ...over })),
    });
    const at = (local: string) => now.mockReturnValue(Date.parse(`${local}:00+05:30`));
    const line = () => screen.queryByTestId("event-holiday");

    it("says so, and to check the listing when there is no way to the host", async () => {
      at("2026-12-25T09:00");
      await open(on());
      await screen.findByTestId("event-ticket");
      expect(screen.getByText(holiday.during("Sankranti", false))).toBeOnTheScreen();
    });

    it("says to check with the host when the app has a way there", async () => {
      at("2027-01-15T09:00");
      const organiser = {
        id: "org-monsoon",
        slug: "monsoon-collective",
        name: "Monsoon Collective",
        instagram: "made_up_name",
        website: null,
      };
      await open(on({ organiser }));
      await screen.findByTestId("event-ticket");
      expect(screen.getByText(holiday.during("Sankranti", true))).toBeOnTheScreen();
    });

    it("says nothing earlier than 21 days before, on another day, once the event has begun or when it is off", async () => {
      const cases: [string, Parameters<typeof on>[0], string][] = [
        ["2026-12-23T09:00", {}, "event-ticket"],
        ["2027-01-10T09:00", { starts_at_local: "2027-01-18T20:00:00+05:30" }, "event-ticket"],
        ["2027-01-15T20:30", {}, "event-ticket"],
        ["2027-01-10T09:00", { status: "called_off" }, "event-called-off"],
      ];
      for (const [local, over, shown] of cases) {
        at(local);
        await open(on(over));
        await screen.findByTestId(shown);
        expect(line()).toBeNull();
        await screen.unmount();
        clearTestClients();
      }
    });
  });

  describe("with no booking page", () => {
    const LINK = "https://wa.me/12025550100";
    const coming = json(200, { rsvp: { shared: false, instagram: null, passed: false } });
    const event = json(200, eventDetailFixture({ ticket_url: LINK, source: { name: "manual", url: LINK } }));

    it("has I'm coming in Book's place, the host's own words, and Save", async () => {
      await open({ "GET /api/events/monsoon-theory": event, "GET /events/monsoon-theory/rsvp": json(200, { rsvp: null }) });
      expect(await screen.findByLabelText(rsvpCopy.action)).toBeOnTheScreen();
      expect(screen.queryByTestId("event-book")).toBeNull();
      expect(screen.getByTestId("event-save")).toBeOnTheScreen();
      expect(screen.getByText(eventDetailFixture().description ?? "")).toBeOnTheScreen();
      expect(screen.getByLabelText(copy.hostCreditLabel("WhatsApp"))).toBeOnTheScreen();
    });

    it("opens the host's WhatsApp itself with a first message, counts it, and never asks about a booking", async () => {
      const app = await open({ "GET /api/events/monsoon-theory": event, "GET /events/monsoon-theory/rsvp": coming });
      await fireEvent.press(await screen.findByTestId("event-message-host"));
      const text = rsvpCopy.firstMessage(eventDetailFixture().title, formatEventWhen(eventDetailFixture().starts_at_local));
      expect(openURL).toHaveBeenLastCalledWith(`${LINK}?text=${encodeURIComponent(text)}`);
      expect(openTab).not.toHaveBeenCalled();
      await settle();
      expect(app.transport.callsTo("POST /events/monsoon-theory/click")).toHaveLength(1);
      expect(app.transport.callsTo("GET /events/monsoon-theory/booking")).toHaveLength(0);
      expect(screen.queryByText(bookingCopy.question)).toBeNull();
    });
  });

  it("has Book, not I'm coming, for an event added by hand whose host has a booking page", async () => {
    const url = "https://tickets.example.com/terrace";
    await open({
      "GET /api/events/monsoon-theory": json(200, eventDetailFixture({ ticket_url: url, source: { name: "tickets.example.com", url } })),
    });
    expect(await screen.findByLabelText(copy.bookLabel("tickets.example.com"))).toBeOnTheScreen();
    expect(screen.queryByLabelText(rsvpCopy.action)).toBeNull();
    await fireEvent.press(screen.getByTestId("event-book"));
    expect(openTab.mock.lastCall?.[0]).toBe(`${url}?${TAG}`);
  });

  it("does not hand anything but a web address to the browser", async () => {
    await open({
      "GET /api/events/monsoon-theory": json(200, eventDetailFixture({ source: { name: "BookMyShow", url: "tel:+910000000100" } })),
    });
    await screen.findByTestId("event-ticket");
    expect(screen.queryByTestId("event-source")).toBeNull();
  });

  it("uses the browser app when the phone has no browser tab", async () => {
    openTab.mockRejectedValueOnce(new Error("no custom tabs"));
    await open();
    await fireEvent.press(await screen.findByTestId("event-book"));
    expect(openURL).toHaveBeenLastCalledWith(`https://example.com/tickets/monsoon-theory?${TAG}`);
    expect(await screen.findByText(bookingCopy.question)).toBeOnTheScreen();
  });

  it("does not crash, or ask about a booking, when nothing can open the link", async () => {
    openTab.mockRejectedValueOnce(new Error("no custom tabs"));
    openURL.mockRejectedValue(new Error("no browser"));
    await open();
    await fireEvent.press(await screen.findByTestId("event-book"));
    await waitFor(() => expect(openURL).toHaveBeenCalled());
    await settle();
    expect(screen.getByTestId("event")).toBeOnTheScreen();
    expect(screen.queryByText(bookingCopy.question)).toBeNull();
  });

  it("asks whether they booked only once the booking page closes, as it does on iOS", async () => {
    let close: () => void = () => undefined;
    openTab.mockReturnValueOnce(
      new Promise((resolve) => {
        close = () => resolve({ type: "cancel" } as Awaited<ReturnType<typeof openBrowserAsync>>);
      }),
    );
    await open();
    await fireEvent.press(await screen.findByTestId("event-book"));
    await settle();
    expect(screen.queryByText(bookingCopy.question)).toBeNull();
    await act(async () => close());
    expect(await screen.findByText(bookingCopy.question)).toBeOnTheScreen();
  });

  it("does not ask for a tap that was dropped because a page was already opening", async () => {
    openTab.mockResolvedValueOnce({ type: "locked" } as Awaited<ReturnType<typeof openBrowserAsync>>);
    await open();
    await fireEvent.press(await screen.findByTestId("event-book"));
    await settle();
    expect(screen.queryByText(bookingCopy.question)).toBeNull();
    expect(openURL).not.toHaveBeenCalled();
  });

  it("does not ask after opening the listing", async () => {
    await open();
    await fireEvent.press(await screen.findByTestId("event-source"));
    await settle();
    expect(screen.queryByText(bookingCopy.question)).toBeNull();
  });

  it("counts the funnel: the show once it is on screen, and Book", async () => {
    await open();
    await screen.findByTestId("event-ticket");
    const props = { event_id: "monsoon-theory", host_id: "org-monsoon", from: "home" };
    expect(mockTrack).toHaveBeenCalledWith("event_viewed", props);
    await fireEvent.press(screen.getByTestId("event-book"));
    expect(mockTrack).toHaveBeenCalledWith("book_tapped", props);
    expect(mockTrack.mock.calls.filter(([name]) => name === "event_viewed")).toHaveLength(1);
  });

  it("adds one view to the host's count by the server's own id, when a link named the event by its slug", async () => {
    const app = await open({ "GET /api/events/monsoon-theory": json(200, eventDetailFixture({ id: "01JD9" })) });
    await screen.findByTestId("event-ticket");
    await app.queryClient.invalidateQueries({ queryKey: queryKeys.eventDetail("monsoon-theory") });
    await app.deps.stats.flush();
    const sent = app.transport.callsTo("POST /stats").map((call) => JSON.parse(call.body ?? ""));
    expect(sent).toEqual([{ id: expect.any(String), views: [{ kind: "event", id: "01JD9", source: "home" }], searches: [] }]);
  });

  it("uses the server's own id for all a member does and sees, when a link named the event by its slug", async () => {
    const byId = eventDetailFixture({ id: "01JD9", going_alone_count: 3 });
    const app = await open({
      "GET /api/events/monsoon-theory": [json(200, byId), json(200, { ...byId, going_alone_count: 4 })],
      "GET /saves": json(200, { saves: [savedFromEvent(byId, "2026-10-28T10:00:00.000Z")] }),
      "GET /events/01JD9/reviews": json(200, eventReviewsFixture({ attended: false, reviewWindow: "open" })),
      "GET /events/01JD9/going-alone": [json(200, { goingAlone: null }), json(200, { goingAlone: { mine: true, tellHost: false } })],
      "PUT /events/01JD9/going-alone": NO_CONTENT,
      "PUT /events/01JD9/attendance": NO_CONTENT,
      "DELETE /events/01JD9/save": NO_CONTENT,
    });
    expect(await screen.findByText(copy.saved)).toBeOnTheScreen();

    // The count on the page is read again, though the page was opened under the slug.
    expect(screen.getByText(goingAloneCopy.count(3))).toBeOnTheScreen();
    await fireEvent.press(await screen.findByLabelText(goingAloneCopy.action));
    expect(await screen.findByText(goingAloneCopy.count(4), {}, { timeout: 10_000 })).toBeOnTheScreen();
    expect(mockTrack).toHaveBeenCalledWith("going_alone_set", { event_id: "01JD9", going: true, tell_host: false });

    await fireEvent.press(await screen.findByLabelText(reviewCopy.action.iWent));
    await fireEvent.press(await screen.findByLabelText(reviewCopy.action.write));
    expect(mockPush).toHaveBeenCalledWith("/event/01JD9/review");

    await fireEvent.press(screen.getByTestId("event-save"));
    expect(mockTrack).toHaveBeenCalledWith("event_saved", { event_id: "01JD9", saved: false });
    await waitFor(() => expect(app.transport.callsTo("DELETE /events/01JD9/save")).toHaveLength(1));
    // What the slug would have asked for.
    expect(app.transport.calls.map(({ url }) => new URL(url).pathname).filter((path) => /\/events\/monsoon-theory\//.test(path))).toEqual(
      [],
    );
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
    app.queryClient.setQueryDefaults(queryKeys.eventDetail(app.eventId), { retry: false });
    await act(() => app.queryClient.invalidateQueries({ queryKey: queryKeys.eventDetail(app.eventId) }));
    expect(await screen.findByText(common.errorGeneric)).toBeOnTheScreen();
    app.transport.set("GET /api/events/monsoon-theory", json(200, eventDetailFixture()));
    await fireEvent.press(screen.getByText(common.retry));
    expect(await screen.findByTestId("event-ticket")).toBeOnTheScreen();
  });

  it("keeps the error up, its button busy, while Try again is under way", async () => {
    const app = await open({ [DETAIL]: json(400, { error: "bad" }) });
    await screen.findByText(common.errorGeneric);
    const read = held(json(200, eventDetailFixture()));
    app.transport.set(DETAIL, read.reply);
    await fireEvent.press(screen.getByText(common.retry));
    await settle();
    expect(screen.getByText(common.errorGeneric)).toBeOnTheScreen();
    expect(screen.getByLabelText(common.retry).props.accessibilityState).toMatchObject({ busy: true });
    expect(screen.queryByTestId("event-loading")).toBeNull();
    await act(async () => read.release());
    expect(await screen.findByTestId("event-ticket")).toBeOnTheScreen();
  });

  it("goes back from the back button", async () => {
    const { onBack } = await open();
    // The loading view has its own back button, which the loaded show replaces; press the one that stays.
    await screen.findByTestId("event-ticket");
    await fireEvent.press(screen.getByTestId("back"));
    expect(onBack).toHaveBeenCalled();
  });

  it("records the booking click without waiting for it, and opens the page", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const app = await open({
      "POST /events/monsoon-theory/click": async () => {
        await held;
        return NO_CONTENT;
      },
    });
    await fireEvent.press(await screen.findByTestId("event-book"));
    expect(openTab).toHaveBeenLastCalledWith(`https://example.com/tickets/monsoon-theory?${TAG}`);
    expect(app.transport.callsTo("POST /events/monsoon-theory/click")).toHaveLength(1);
    await act(async () => release());
  });

  it("saves the event, shows it saved at once, and counts it", async () => {
    const after = { saves: [savedFromEvent(eventDetailFixture(), "2026-10-29T10:00:00.000Z")] };
    const app = await open({ "GET /saves": [json(200, { saves: [] }), json(200, after)] });
    await fireEvent.press(await screen.findByTestId("event-save"));
    expect(await screen.findByText(copy.saved)).toBeOnTheScreen();
    await waitFor(() => expect(app.transport.callsTo("PUT /events/monsoon-theory/save")).toHaveLength(1));
    expect(mockTrack).toHaveBeenCalledWith("event_saved", { event_id: "monsoon-theory", saved: true });
  });

  it("drops Book, Save and the booking question once the event has started, and keeps the review action", async () => {
    now.mockReturnValue(Date.parse("2026-10-30T15:00:00.000Z"));
    await open({ "GET /events/monsoon-theory/booking": json(200, { state: "ask" }) });
    await screen.findByTestId("event-ticket");
    await settle();
    expect(screen.queryByText(bookingCopy.question)).toBeNull();
    expect(screen.queryByTestId("event-book")).toBeNull();
    expect(screen.queryByTestId("event-save")).toBeNull();
    expect(await screen.findByTestId("review-action")).toBeOnTheScreen();
  });

  it("opens the host page", async () => {
    const { onOpenHost } = await open();
    await fireEvent.press(await screen.findByTestId("event-host"));
    expect(onOpenHost).toHaveBeenCalledWith("org-monsoon");
  });

  it("shows the rollup and three reviews labelled as members' words, and the review action", async () => {
    await open();
    expect(await screen.findByText(reviewCopy.membersWords)).toBeOnTheScreen();
    expect(screen.getAllByTestId("review-card")).toHaveLength(3);
    expect(screen.getByTestId("review-action")).toBeOnTheScreen();
  });

  it("Report on a review opens an email to the grievance officer naming the review and the event", async () => {
    await open();
    expect(await screen.findAllByTestId("review-report")).toHaveLength(3);
    await fireEvent.press(screen.getByLabelText(reviewCopy.card.reportLabel("Meera")));
    expect(openURL).toHaveBeenCalledWith(
      `mailto:grievance@example.com?subject=${encodeURIComponent("Report review rv-1 on event monsoon-theory: The Monsoon Theory")}`,
    );
  });

  it("leaves Report off the member's own review", async () => {
    await open({ "GET /events/monsoon-theory/reviews": json(200, eventReviewsFixture({ mine: myReviewFixture({ id: "rv-2" }) })) });
    await screen.findByText("Arjun");
    expect(screen.getAllByTestId("review-card")).toHaveLength(3);
    expect(await screen.findAllByTestId("review-report")).toHaveLength(2);
    expect(screen.queryByLabelText(reviewCopy.card.reportLabel("Arjun"))).toBeNull();
    expect(screen.getByLabelText(reviewCopy.card.reportLabel("Meera"))).toBeOnTheScreen();
  });

  it("shows the newcomer note once members' reviews meet the bar, and not before", async () => {
    const rollup = { count: 10, averageRating: 4.6, newcomerFriendly: { yes: 8, somewhat: 2, no: 0 }, welcomed: 9 };
    await open({ "GET /events/monsoon-theory/reviews": json(200, eventReviewsFixture({ rollup })) });
    expect(await screen.findByText(reviewCopy.rollup.welcoming(9, 10))).toBeOnTheScreen();
    clearTestClients();
    await open({ "GET /events/monsoon-theory/reviews": json(200, eventReviewsFixture({ rollup: { ...rollup, welcomed: 6 } })) });
    await screen.findByTestId("rating-rollup");
    expect(screen.queryByTestId("newcomer-badge")).toBeNull();
  });

  it("opens the sheet on the plan, sends what the person left in it, and counts which message it was without its words", async () => {
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
    await open();
    await fireEvent.press(await screen.findByLabelText(copy.share));
    expect(share).not.toHaveBeenCalled();
    const field = screen.getByTestId("share-message");
    expect(field.props.value).toContain("I'm going to The Monsoon Theory\nFri 30 Oct, 8:00 PM\nPhoenix Arena, Hitec City");
    expect(field.props.value).toContain("https://go.example.com/e/monsoon-theory");
    await fireEvent.changeText(field, "See you at eight");
    await fireEvent.press(screen.getByTestId("share-send"));
    expect(share).toHaveBeenCalledWith({ message: "See you at eight" });
    expect(mockTrack.mock.calls.filter(([name]) => name === "event_shared")).toEqual([
      ["event_shared", { event_id: "monsoon-theory", draft: "plan", named: false, language: null }],
    ]);
    expect(screen.queryByTestId("share-sheet")).toBeNull();
    share.mockRestore();
  });

  it("sends the title, the IST date and the event link from Just the link", async () => {
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
    await open();
    await fireEvent.press(await screen.findByLabelText(copy.share));
    await fireEvent.press(screen.getByTestId("share-link"));
    expect(share).toHaveBeenCalledWith({ message: LINK_MESSAGE });
    expect(mockTrack).toHaveBeenCalledWith("event_shared", { event_id: "monsoon-theory", draft: "link", named: false, language: null });
    share.mockRestore();
  });

  it("puts both first names in the link of the question, and counts only that there was one", async () => {
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
    await open();
    await fireEvent.press(await screen.findByLabelText(copy.share));
    await fireEvent.press(screen.getByTestId("share-ask"));
    await fireEvent.changeText(screen.getByTestId("share-name"), "Priya");
    const from = meFixture().profile.firstName;
    expect(from).toBeTruthy();
    // The sender's name can come after the sheet has opened.
    await waitFor(() => expect(screen.getByTestId("share-message").props.value).toContain(`from=${from}`));
    await fireEvent.press(screen.getByTestId("share-send"));
    expect(share.mock.calls[0]?.[0]).toEqual({
      message: expect.stringContaining(`Your invite: https://go.example.com/i/monsoon-theory#to=Priya&from=${from}`),
    });
    expect(mockTrack).toHaveBeenCalledWith("event_shared", { event_id: "monsoon-theory", draft: "ask", named: true, language: "en" });
    share.mockRestore();
  });

  it("opens the question in the language picked last time, and counts which one", async () => {
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
    await open();
    await fireEvent.press(await screen.findByLabelText(copy.share));
    await fireEvent.press(screen.getByTestId("share-ask"));
    await fireEvent.press(screen.getByTestId("share-in-te"));
    await fireEvent.press(screen.getByTestId("share-send"));
    await fireEvent.press(await screen.findByLabelText(copy.share));
    await fireEvent.press(screen.getByTestId("share-ask"));
    expect(screen.getByTestId("share-in-te")).toBeChecked();
    expect(screen.getByTestId("share-message").props.value).toContain("Kalisi veldama? The Monsoon Theory");
    expect(mockTrack).toHaveBeenCalledWith("event_shared", { event_id: "monsoon-theory", draft: "ask", named: false, language: "te" });
    share.mockRestore();
  });

  it("does not count a share the person dismissed, and keeps the sheet with what they wrote", async () => {
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: Share.dismissedAction, activityType: undefined });
    await open();
    await fireEvent.press(await screen.findByLabelText(copy.share));
    await fireEvent.changeText(screen.getByTestId("share-message"), "See you at eight");
    await fireEvent.press(screen.getByTestId("share-send"));
    expect(share).toHaveBeenCalled();
    expect(mockTrack).not.toHaveBeenCalledWith("event_shared", expect.anything());
    expect(screen.getByTestId("share-message").props.value).toBe("See you at eight");
    expect(screen.getByTestId("share-send")).toBeEnabled();
    share.mockRestore();
  });

  it("keeps the sheet and the person's words on Android, which says shared before anything is picked", async () => {
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
    await open();
    await fireEvent.press(await screen.findByLabelText(copy.share));
    await fireEvent.changeText(screen.getByTestId("share-message"), "See you at eight");
    const os = jest.replaceProperty(Platform, "OS", "android");
    await fireEvent.press(screen.getByTestId("share-send"));
    os.restore();
    expect(mockTrack).toHaveBeenCalledWith("event_shared", { event_id: "monsoon-theory", draft: "plan", named: false, language: null });
    expect(screen.getByTestId("share-message").props.value).toBe("See you at eight");
    expect(screen.getByTestId("share-send")).toBeEnabled();
    share.mockRestore();
  });

  it("does not change or drop an open message when fresher facts arrive", async () => {
    const app = await open();
    await fireEvent.press(await screen.findByLabelText(copy.share));
    const before = screen.getByTestId("share-message").props.value;
    await act(async () => {
      app.queryClient.setQueryData(
        queryKeys.eventDetail("monsoon-theory"),
        eventDetailFixture({ title: "Moved Night", starts_at: "2026-10-28T14:30:00.000Z", starts_at_local: "2026-10-28T20:00:00+05:30" }),
      );
    });
    expect(await screen.findByLabelText(/Moved Night/)).toBeOnTheScreen();
    expect(screen.getByTestId("share-message").props.value).toBe(before);
  });

  it("sends the link at once when the event has begun", async () => {
    now.mockReturnValue(Date.parse("2026-10-30T14:31:00.000Z"));
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
    await open();
    await fireEvent.press(await screen.findByLabelText(copy.share));
    expect(share).toHaveBeenCalledWith({ message: LINK_MESSAGE });
    expect(screen.queryByTestId("share-sheet")).toBeNull();
    share.mockRestore();
  });

  it("hides the reviews section when the reviews do not load", async () => {
    await open({ "GET /events/monsoon-theory/reviews": json(500, { error: "internal" }) });
    await screen.findByTestId("event-ticket");
    expect(screen.queryByTestId("event-reviews")).toBeNull();
    expect(screen.queryByText(reviewCopy.membersWords)).toBeNull();
  });
  it("follows the event's series from the repeats line", async () => {
    const followed = { kind: "series", id: "series-monsoon", name: "Monsoon Theory", followedAt: "2026-10-29T10:00:00.000Z" };
    const app = await open({
      "PUT /series/series-monsoon/follow": NO_CONTENT,
      // The list is read again once the follow settles.
      "GET /follows": [json(200, { follows: [] }), json(200, { follows: [followed] })],
    });
    await fireEvent.press(await screen.findByLabelText(copy.followSeriesLabel));
    expect(await screen.findByLabelText(copy.followingSeriesLabel)).toBeOnTheScreen();
    // The button changes before the request goes out.
    await waitFor(() => expect(app.transport.callsTo("PUT /series/series-monsoon/follow")).toHaveLength(1));
  });

  it("leaves out the series follow for a one-off event", async () => {
    await open({ "GET /api/events/monsoon-theory": json(200, eventDetailFixture({ series: null })) });
    await screen.findByTestId("event-ticket");
    expect(screen.queryByTestId("event-series-follow")).toBeNull();
  });

  it("shows the going-alone count from the detail and offers the member's own mark", async () => {
    await open({ "GET /api/events/monsoon-theory": json(200, eventDetailFixture({ going_alone_count: 4 })) });
    expect(await screen.findByText(goingAloneCopy.count(4))).toBeOnTheScreen();
    expect(await screen.findByLabelText(goingAloneCopy.action)).toBeOnTheScreen();
  });
});

describe("an event that changed or was called off", () => {
  const change = {
    eventId: "monsoon-theory",
    time: null,
    place: { was: "Lamakaan", now: "Phoenix Arena" },
    backOn: false,
  };

  it("waits for what moved when a notice opened it, so the note never moves Book", async () => {
    const saves = held(json(200, { saves: [], changes: [change] }));
    await open({ "GET /saves": saves.reply }, { from: "notice", changed: true });
    await settle();
    expect(screen.queryByTestId("event-book")).toBeNull();
    await act(async () => saves.release());
    expect(await screen.findByTestId("event-changed")).toBeOnTheScreen();
    expect(screen.getByTestId("event-book")).toBeOnTheScreen();
  });

  it("does not wait for ever when the saves cannot be read", async () => {
    await open({ "GET /saves": json(404, { error: { code: "not_found", message: "x" } }) }, { from: "notice", changed: true });
    expect(await screen.findByTestId("event-book")).toBeOnTheScreen();
  });

  it("never shows an old copy with Book when the notice says it is off", async () => {
    const detail = held(json(200, eventDetailFixture({ status: "called_off" })));
    await open(
      { [DETAIL]: detail.reply },
      {
        from: "notice",
        changed: true,
        before: (app) => {
          app.queryClient.setQueryData(queryKeys.eventDetail("monsoon-theory"), eventDetailFixture());
          void app.queryClient.invalidateQueries({ queryKey: queryKeys.eventDetails() });
        },
      },
    );
    await settle();
    expect(screen.queryByTestId("event-book")).toBeNull();
    await act(async () => detail.release());
    expect(await screen.findByTestId("event-called-off")).toBeOnTheScreen();
    expect(screen.queryByTestId("share-event")).toBeNull();
    expect(views()).toHaveLength(0);
  });

  it("shows the page it holds at once when a reminder opened it, however slow the reads are", async () => {
    const [detail, saves] = [held(json(200, eventDetailFixture())), held(json(200, { saves: [] }))];
    await open(
      { [DETAIL]: detail.reply, "GET /saves": saves.reply },
      {
        from: "notice",
        before: (app) => app.queryClient.setQueryData(queryKeys.eventDetail("monsoon-theory"), eventDetailFixture(), { updatedAt: 1 }),
      },
    );
    expect(screen.getByTestId("event-book")).toBeOnTheScreen();
    await act(async () => {
      detail.release();
      saves.release();
    });
  });

  it("says when a site last listed it, by the Indian day", async () => {
    // 11:30 PM in India on 28 Oct, read on 29 Oct.
    await open({ [DETAIL]: json(200, eventDetailFixture({ checked_at: "2026-10-28T18:00:00.000Z" })) });
    expect(await screen.findByTestId("event-checked")).toHaveTextContent("Checked yesterday");
  });
});

it("asks nobody when they will leave for an event that is gone, though the phone still holds its page and the plan", async () => {
  const app = await open({ "GET /events/monsoon-theory/going-alone": json(200, { goingAlone: { mine: true, tellHost: false } }) });
  expect(await screen.findByText(leaveCopy.question)).toBeOnTheScreen();
  app.transport.set(DETAIL, json(404, { error: "not_found" }));
  await act(() => app.queryClient.invalidateQueries({ queryKey: queryKeys.eventDetails() }));
  await waitFor(() => expect(screen.queryByText(leaveCopy.question)).toBeNull());
  expect(screen.getByTestId("event-ticket")).toBeOnTheScreen();
});

describe("Try again while the read waits for the network", () => {
  it("asks the server at once, with the button busy", async () => {
    const app = await open({ [DETAIL]: new Error("no network") });
    // The first failure waits a second for its retry, and only then for the network.
    await waitFor(() => expect(app.queryClient.getQueryState(queryKeys.eventDetail("monsoon-theory"))?.fetchStatus).toBe("paused"), {
      timeout: 4000,
    });
    expect(await screen.findByText(common.errorOffline)).toBeOnTheScreen();
    const read = held(json(200, eventDetailFixture()));
    app.transport.set(DETAIL, read.reply);
    await fireEvent.press(screen.getByText(common.retry));
    await waitFor(() => expect(screen.getByLabelText(common.retry).props.accessibilityState).toMatchObject({ busy: true }));
    await act(async () => read.release());
    expect(await screen.findByTestId("event-ticket")).toBeOnTheScreen();
    await act(async () => app.deps.connectivity.report(true));
  });
});

describe("an event the phone has in a list", () => {
  it("shows its top before the page is read, with nothing to press by mistake below, and counts one view when the page is in", async () => {
    const read = held(json(200, eventDetailFixture({ going_alone_count: 4 })));
    await open({ [DETAIL]: read.reply }, { before: listed });
    expect(screen.getByTestId("event-marquee")).toBeOnTheScreen();
    expect(screen.getByTestId("event-host")).toBeOnTheScreen();
    expect(screen.getByTestId("event-loading")).toBeOnTheScreen();
    await settle();
    expect(screen.queryByTestId("event-ticket")).toBeNull();
    expect(screen.queryByTestId("event-save")).toBeNull();
    expect(views()).toHaveLength(0);
    const marquee = screen.getByTestId("event-marquee");

    await act(async () => read.release());
    expect(await screen.findByTestId("event-ticket")).toBeOnTheScreen();
    expect(screen.queryByTestId("event-loading")).toBeNull();
    // The top stays as it is: only the rest arrives.
    expect(screen.getByTestId("event-marquee")).toBe(marquee);
    expect(screen.getByText(goingAloneCopy.count(4))).toBeOnTheScreen();
    expect(screen.getByTestId("event-repeats")).toBeOnTheScreen();
    expect(views()).toEqual([["event_viewed", { event_id: "monsoon-theory", from: "home", host_id: "org-monsoon" }]]);
  });

  it("shares before the page is read, with the same messages", async () => {
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
    const read = held(json(200, eventDetailFixture()));
    await open({ [DETAIL]: read.reply }, { before: listed });
    await fireEvent.press(screen.getByLabelText(copy.share));
    expect(screen.getByTestId("share-message").props.value).toContain("I'm going to The Monsoon Theory");
    await fireEvent.press(screen.getByTestId("share-link"));
    expect(share).toHaveBeenCalledWith({ message: LINK_MESSAGE });
    share.mockRestore();
    await act(async () => read.release());
  });

  it("gives way to not found, and does not come back while the event is read again", async () => {
    const app = await open({ [DETAIL]: json(404, { error: "not_found" }) }, { before: listed });
    expect(await screen.findByText(copy.notFound.title)).toBeOnTheScreen();
    expect(screen.queryByTestId("event-marquee")).toBeNull();
    expect(views()).toHaveLength(0);
    const again = held(json(404, { error: "not_found" }));
    app.transport.set(DETAIL, again.reply);
    await act(async () => void app.queryClient.invalidateQueries({ queryKey: queryKeys.eventDetail("monsoon-theory") }));
    expect(screen.queryByTestId("event-marquee")).toBeNull();
    await act(async () => again.release());
    expect(await screen.findByText(copy.notFound.title)).toBeOnTheScreen();
  });

  it("says so under the top when the read fails, and Try again fills the page in", async () => {
    const app = await open({ [DETAIL]: json(400, { error: "bad" }) }, { before: listed });
    expect(await screen.findByText(common.errorGeneric)).toBeOnTheScreen();
    expect(screen.getByTestId("event-marquee")).toBeOnTheScreen();
    expect(screen.queryByTestId("event-ticket")).toBeNull();
    expect(views()).toHaveLength(0);
    app.transport.set(DETAIL, json(200, eventDetailFixture()));
    await fireEvent.press(screen.getByText(common.retry));
    expect(await screen.findByTestId("event-ticket")).toBeOnTheScreen();
    expect(screen.queryByText(common.errorGeneric)).toBeNull();
    expect(views()).toHaveLength(1);
  });

  it("keeps the copy it opened with when the list changes behind it", async () => {
    const read = held(json(200, eventDetailFixture()));
    const app = await open({ [DETAIL]: read.reply }, { before: listed });
    await settle();
    await act(async () => void app.queryClient.setQueryData(queryKeys.eventsList({}), { pages: [eventPage([])], pageParams: [null] }));
    expect(screen.getByTestId("event-marquee")).toBeOnTheScreen();
    await act(async () => read.release());
  });

  it("says how to find the host with no signal after a cold start, on the day, from the page they opened two days before", async () => {
    const door = Date.parse("2026-10-30T19:30:00+05:30");
    now.mockReturnValue(door);
    const last = testQueryClient();
    const newcomer = { ...eventDetailFixture().newcomer, find_us: "The long table by the yellow lamp" };
    last.setQueryData(queryKeys.eventDetail("monsoon-theory"), eventDetailFixture({ newcomer }), { updatedAt: BEFORE_START });
    const cacheStore = memoryKv();
    const persister = createCachePersister(cacheStore, { throttleMs: 0 });
    const clientState = dehydrate(last, dehydrateOptions);
    void persister.persistClient({ timestamp: door - 2 * 86_400_000, buster: cacheBuster("0.0.0-test", TEST_USER), clientState });
    await settle();
    const app = await open({ [DETAIL]: new Error("no network") }, { cacheStore });
    expect(await screen.findByTestId("event-find-them")).toHaveTextContent(/The long table by the yellow lamp/);
    await act(async () => app.deps.connectivity.report(true));
  });

  it("is found in the lists on disk after a cold start from a link", async () => {
    const last = testQueryClient();
    last.setQueryData(queryKeys.eventsList({}), LIST, { updatedAt: BEFORE_START });
    const cacheStore = memoryKv();
    cacheStore.set(
      CACHE_STORE_KEY,
      JSON.stringify({ timestamp: BEFORE_START, buster: cacheBuster("0.0.0-test", TEST_USER), clientState: dehydrate(last) }),
    );
    const read = held(json(200, eventDetailFixture()));
    await open({ [DETAIL]: read.reply }, { cacheStore });
    expect(await screen.findByTestId("event-marquee")).toBeOnTheScreen();
    expect(screen.queryByTestId("event-ticket")).toBeNull();
    await act(async () => read.release());
  });
});

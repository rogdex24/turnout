import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Linking, Share } from "react-native";
import { eventFixture, eventPage } from "@/api/eventFixtures";
import { hostFixture } from "@/api/hostFixtures";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { common } from "@/copy/common";
import { host as copy } from "@/copy/host";
import { review as reviewCopy } from "@/copy/review";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { moments } from "@/ui/moments";
import { HostScreen } from "./HostScreen";
import { instagramUrl } from "./HostView";

const mockTrack = jest.fn();
jest.mock("@/analytics", () => ({ telemetry: () => ({ start: () => undefined, setConsent: () => undefined, track: mockTrack }) }));

afterEach(() => {
  clearTestClients();
  mockTrack.mockClear();
});

const NO_CONTENT = { status: 204, text: "", retryAfter: null };

async function open(routes: Record<string, RouteReply | RouteReply[]>) {
  const app = await createTestApp({
    me: meFixture(),
    welcomeSeen: true,
    routes: {
      "GET /api/organisers/org-1": json(200, hostFixture()),
      "GET /api/events": json(200, eventPage([eventFixture({ id: "ev-9", title: "Saturday board games" })])),
      "GET /follows": json(200, { follows: [] }),
      ...routes,
    },
  });
  const onOpenEvent = jest.fn();
  const onSeeEvents = jest.fn();
  await render(
    <AppProviders deps={app.deps}>
      <HostScreen hostId="org-1" from="event" onBack={jest.fn()} onOpenEvent={onOpenEvent} onSeeEvents={onSeeEvents} />
    </AppProviders>,
  );
  return { ...app, onOpenEvent, onSeeEvents };
}

it("shows the host, their dates filtered to them, and opens a date", async () => {
  const app = await open({});
  expect(await screen.findByText("Boardroom Club")).toBeOnTheScreen();
  expect(screen.getByText("Every Saturday, 4 pm")).toBeOnTheScreen();
  expect(screen.getByText(copy.skill.none_needed)).toBeOnTheScreen();
  await fireEvent.press(await screen.findByTestId("host-event-ev-9"));
  expect(app.onOpenEvent).toHaveBeenCalledWith("ev-9");
  expect(new URL(app.transport.callsTo("GET /api/events")[0]!.url).searchParams.get("organiser")).toBe("org-1");
});

it("says what the evening is like in words, and never how to find the host, which is about one date", async () => {
  const newcomer = {
    ...hostFixture().newcomer,
    food: "none",
    alcohol: "none",
    taking_part: "everyone_joins",
    find_us: "The blue door",
  } as const;
  await open({ "GET /api/organisers/org-1": json(200, hostFixture({ newcomer })) });
  for (const line of ["No food", "No alcohol", "Everyone joins in"]) expect(await screen.findByText(line)).toBeOnTheScreen();
  expect(screen.queryByText("The blue door")).toBeNull();
});

it("follows the host", async () => {
  const followed = { kind: "organiser", id: "org-1", name: "Boardroom Club", followedAt: "2026-12-10T10:00:00.000Z" };
  const app = await open({
    "PUT /organisers/org-1/follow": NO_CONTENT,
    // The list is read again once the follow settles.
    "GET /follows": [json(200, { follows: [] }), json(200, { follows: [followed] })],
  });
  await fireEvent.press(await screen.findByLabelText(copy.followLabel("Boardroom Club")));
  expect(await screen.findByLabelText(copy.followingLabel("Boardroom Club"))).toBeOnTheScreen();
  // The button changes before the request goes out.
  await waitFor(() => expect(app.transport.callsTo("PUT /organisers/org-1/follow")).toHaveLength(1));
  expect(mockTrack).toHaveBeenCalledWith("host_followed", { host_id: "org-1", followed: true });
});

it("warns with a buzz when the follow does not save, and puts Follow back", async () => {
  const error = jest.spyOn(moments, "error").mockImplementation(() => undefined);
  await open({ "PUT /organisers/org-1/follow": json(500, { error: { code: "internal", message: "x" } }) });
  await fireEvent.press(await screen.findByLabelText(copy.followLabel("Boardroom Club")));
  await waitFor(() => expect(error).toHaveBeenCalledTimes(1));
  expect(await screen.findByLabelText(copy.followLabel("Boardroom Club"))).toBeOnTheScreen();
  error.mockRestore();
});

it("keeps the error up, its button busy, while Try again is under way", async () => {
  const app = await open({ "GET /api/organisers/org-1": json(400, { error: "bad" }) });
  await screen.findByText(common.errorGeneric);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  app.transport.set("GET /api/organisers/org-1", () => gate.then(() => json(200, hostFixture())));
  await fireEvent.press(screen.getByText(common.retry));
  await waitFor(() => expect(screen.getByLabelText(common.retry).props.accessibilityState).toMatchObject({ busy: true }));
  expect(screen.queryByLabelText(copy.loading)).toBeNull();
  await act(async () => release());
  expect(await screen.findByText("Boardroom Club")).toBeOnTheScreen();
});

it("shows the newcomer note from members' reviews, and shares the host's page", async () => {
  const share = jest.spyOn(Share, "share").mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
  const rating = { count: 38, averageRating: 4.6, newcomerFriendly: { yes: 30, somewhat: 6, no: 2 }, welcomed: 34 };
  await open({ "GET /api/organisers/org-1": json(200, hostFixture({ rating })) });
  expect(await screen.findByText(reviewCopy.rollup.welcoming(34, 38))).toBeOnTheScreen();
  await fireEvent.press(screen.getByLabelText(copy.shareLabel("Boardroom Club")));
  expect(share).toHaveBeenCalledWith({ message: copy.shareMessage("Boardroom Club", "https://example.test/hosts/boardroom-club") });
  expect(mockTrack).toHaveBeenCalledWith("host_shared", { host_id: "org-1" });
  share.mockRestore();
});

// The host page handed both links to the browser and kept no record of it.
it("counts a tap on the host's website and Instagram, and marks only the website link as ours", async () => {
  const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  const app = await open({});
  await fireEvent.press(await screen.findByLabelText(copy.linkLabel(copy.website)));
  expect(openURL).toHaveBeenLastCalledWith("https://example.test?utm_source=turnout&utm_medium=referral");
  await fireEvent.press(screen.getByLabelText(copy.linkLabel(copy.instagram)));
  expect(openURL).toHaveBeenLastCalledWith("https://www.instagram.com/boardroomclub/");
  expect(mockTrack.mock.calls).toEqual([
    ["host_link_opened", { host_id: "org-1", link: "website" }],
    ["host_link_opened", { host_id: "org-1", link: "instagram" }],
  ]);
  await app.deps.stats.flush();
  const sent = app.transport.callsTo("POST /stats").map((call) => JSON.parse(call.body ?? ""));
  expect(sent).toEqual([
    {
      id: expect.any(String),
      views: [
        { kind: "host", id: "org-1", source: "event" },
        { kind: "host_website", id: "org-1", source: "host" },
        { kind: "host_instagram", id: "org-1", source: "host" },
      ],
      searches: [],
    },
  ]);
  openURL.mockRestore();
});

it("counts no tap on a website the app refuses to open", async () => {
  const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  await open({ "GET /api/organisers/org-1": json(200, hostFixture({ website: "intent://example.test" })) });
  await fireEvent.press(await screen.findByLabelText(copy.linkLabel(copy.website)));
  expect(openURL).not.toHaveBeenCalled();
  expect(mockTrack).not.toHaveBeenCalled();
  openURL.mockRestore();
});

it("says no dates are posted yet and invites a follow", async () => {
  await open({ "GET /api/events": json(200, eventPage([])) });
  expect(await screen.findByText(copy.noDates)).toBeOnTheScreen();
});

it("shows not found for a host with nothing listed", async () => {
  const app = await open({ "GET /api/organisers/org-1": json(404, { error: { code: "not_found", message: "x" } }) });
  await fireEvent.press(await screen.findByLabelText(copy.notFound.action));
  // They do not follow this one, and it cannot be followed.
  expect(screen.queryByTestId("host-follow")).toBeNull();
  expect(app.onSeeEvents).toHaveBeenCalled();
});

it("lets a member stop following a host whose page is gone, and offers no follow after that", async () => {
  const followed = { kind: "organiser", id: "org-1", name: "Boardroom Club", followedAt: "2026-12-10T10:00:00.000Z" };
  const app = await open({
    "GET /api/organisers/org-1": json(404, { error: { code: "not_found", message: "x" } }),
    "GET /follows": [json(200, { follows: [followed] }), json(200, { follows: [] })],
    "DELETE /organisers/org-1/follow": NO_CONTENT,
  });
  await fireEvent.press(await screen.findByLabelText(copy.followingLabel("Boardroom Club")));
  await waitFor(() => expect(app.transport.callsTo("DELETE /organisers/org-1/follow")).toHaveLength(1));
  // The request can go out before the screen has drawn the change.
  await waitFor(() => expect(screen.queryByTestId("host-follow")).toBeNull());
  expect(screen.getByText(copy.notFound.title)).toBeOnTheScreen();
  expect(mockTrack).toHaveBeenCalledWith("host_followed", { host_id: "org-1", followed: false });
});

it("turns a stored handle into the Instagram address", () => {
  expect(instagramUrl("boardroomclub")).toBe("https://www.instagram.com/boardroomclub/");
  expect(instagramUrl("@boardroomclub")).toBe("https://www.instagram.com/boardroomclub/");
  expect(instagramUrl("https://instagram.com/x")).toBe("https://instagram.com/x");
});

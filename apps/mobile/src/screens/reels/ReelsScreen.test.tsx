import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import type { Reel } from "@turnout/contract/app/reels";
import { Animated, BackHandler, Linking, Text } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { common } from "@/copy/common";
import { reels as copy } from "@/copy/reels";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { EMBED_DEADLINE_MS } from "./InstagramEmbed";
import { type EventPageProps, ReelPage } from "./ReelPage";
import { ReelsScreen } from "./ReelsScreen";
import { PRIME_AFTER_MS } from "./ReelsView";

// The shared mock keeps only the address; this one also hands the page's callbacks to the test and records what the app injects.
jest.mock("react-native-webview", () => {
  const React = require("react");
  const { View } = require("react-native");
  const injected: string[] = [];
  const WebView = React.forwardRef(
    ({ source, testID, ...handlers }: { source: { uri: string }; testID?: string } & Record<string, unknown>, ref: unknown) => {
      React.useImperativeHandle(ref, () => ({ injectJavaScript: (script: string) => injected.push(script) }));
      const { onMessage, onRenderProcessGone, onContentProcessDidTerminate, onShouldStartLoadWithRequest, originWhitelist } = handlers;
      return React.createElement(View, {
        testID,
        accessibilityHint: source.uri,
        onMessage,
        onRenderProcessGone,
        onContentProcessDidTerminate,
        onShouldStartLoadWithRequest,
        originWhitelist,
      });
    },
  );
  return { __esModule: true, WebView, default: WebView, injected };
});

const injected: string[] = jest.requireMock("react-native-webview").injected;

// Set while a test runs on fake timers: settling then moves the fake clock instead of waiting on the real one.
let faked = false;
const settle = () => act(() => (faked ? jest.advanceTimersByTimeAsync(20) : new Promise<void>((resolve) => setTimeout(resolve, 20))));

afterEach(async () => {
  await settle();
  clearTestClients();
});

const reel = (n: number, saved = false): Reel => ({
  id: `reel-${n}`,
  source: "instagram",
  shortcode: `CODE${n}x`,
  eventId: `event-${n}`,
  eventTitle: `Event ${n}`,
  startsAt: "2026-12-12T13:30:00.000Z",
  saved,
});

const EventPage = ({ eventId, active }: EventPageProps) => (
  <Text accessibilityHint={active ? "in view" : "out of view"}>{`event page ${eventId}`}</Text>
);

async function open(routes: Record<string, RouteReply | RouteReply[]>, playing = true) {
  const app = await createTestApp({ me: meFixture({ handle: { state: "approved" } }), welcomeSeen: true, routes });
  const view = await render(
    <AppProviders deps={app.deps}>
      <ReelsScreen EventPage={EventPage} playing={playing} />
    </AppProviders>,
  );
  // The feed measures its frame before it draws a page. The loading view has the same test id, so let the feed arrive first.
  await screen.findByTestId("reels");
  await settle();
  await act(async () => fireEvent(screen.getByTestId("reels"), "layout", { nativeEvent: { layout: { width: 390, height: 844 } } }));
  await settle();
  return { ...app, view };
}

const hidden = { includeHiddenElements: true };
const embedUrl = (n: number) => `https://www.instagram.com/reel/CODE${n}x/embed/`;
const firstEmbed = async () => {
  const [embed] = await screen.findAllByTestId("reel-embed", hidden);
  if (!embed) throw new Error("no embed");
  return embed;
};
const message = (n: number, data: string) => ({ nativeEvent: { url: embedUrl(n), data } });

describe("ReelsScreen", () => {
  test("shows the first reel's Instagram embed and its show", async () => {
    await open({ "GET /reels": json(200, { reels: [reel(1), reel(2)], next: null }) });
    const [embed] = await screen.findAllByTestId("reel-embed", hidden);
    expect(embed?.props.accessibilityHint).toBe("https://www.instagram.com/reel/CODE1x/embed/");
    expect(screen.getByText("Event 1")).toBeOnTheScreen();
    // The hint is hidden from screen readers, which read the show line instead.
    expect(screen.getAllByText(copy.swipeHint, { includeHiddenElements: true }).length).toBeGreaterThan(0);
    // The show's page waits for the member to head towards it, and screen readers skip it meanwhile.
    expect(screen.queryByText("event page event-1", { includeHiddenElements: true })).toBeNull();
    expect(screen.getAllByTestId("reel-show", { includeHiddenElements: true })[0]?.props.importantForAccessibility).toBe(
      "no-hide-descendants",
    );
  });

  test("a show with only a date shows the day, never a made-up midnight time", async () => {
    const allDay = { ...reel(1), startsAt: "2026-12-11T18:30:00.000Z", isAllDay: true };
    await open({ "GET /reels": json(200, { reels: [allDay], next: null }) });
    expect(await screen.findByText("Sat 12 Dec")).toBeOnTheScreen();
    expect(screen.queryByText(/12:00 AM/)).toBeNull();
  });

  test("the heart saves at once and sends the save", async () => {
    const app = await open({
      "GET /reels": json(200, { reels: [reel(1)], next: null }),
      "PUT /reels/reel-1/save": { status: 204, text: "", retryAfter: null },
    });
    await fireEvent.press(await screen.findByLabelText(copy.save));
    expect(await screen.findByLabelText(copy.saved)).toBeOnTheScreen();
    await waitFor(() => expect(app.transport.callsTo("PUT /reels/reel-1/save").length).toBe(1));
  });

  test("the heart pops when its reel is saved, not when the page is reused for a saved one", async () => {
    const spring = jest.spyOn(Animated, "spring");
    const { deps } = await createTestApp({ me: meFixture(), welcomeSeen: true });
    const page = (shown: Reel) => (
      <AppProviders deps={deps}>
        <ReelPage
          reel={shown}
          index={0}
          scroll={{ get: () => 0 } as SharedValue<number>}
          width={390}
          height={844}
          active={false}
          near={false}
          prime={false}
          onToggleSave={() => undefined}
          EventPage={EventPage}
        />
      </AppProviders>
    );
    await render(page(reel(1)));
    // Its art is there before it is the video's turn to load.
    expect(screen.getByTestId("reel-wait", { includeHiddenElements: true })).toBeOnTheScreen();
    await screen.rerender(page(reel(2, true)));
    await settle();
    expect(spring).not.toHaveBeenCalled();
    await screen.rerender(page(reel(2)));
    await screen.rerender(page(reel(2, true)));
    await settle();
    expect(spring).toHaveBeenCalledTimes(1);
    spring.mockRestore();
  });

  test("a refused save puts the heart back", async () => {
    await open({
      "GET /reels": json(200, { reels: [reel(1)], next: null }),
      "PUT /reels/reel-1/save": json(404, { error: { code: "not_found", message: "not found" } }),
    });
    await fireEvent.press(await screen.findByLabelText(copy.save));
    expect(await screen.findByLabelText(copy.save)).toBeOnTheScreen();
  });

  const tap = { nativeEvent: { locationX: 100, locationY: 300 } };

  test("a double tap on the video saves the reel and pops a heart", async () => {
    const app = await open({
      "GET /reels": json(200, { reels: [reel(1)], next: null }),
      "PUT /reels/reel-1/save": { status: 204, text: "", retryAfter: null },
    });
    const [video] = await screen.findAllByTestId("reel-video");
    if (!video) throw new Error("no video layer");
    await fireEvent.press(video, tap);
    await fireEvent.press(video, tap);
    expect(await screen.findByLabelText(copy.saved)).toBeOnTheScreen();
    expect(screen.getByTestId("reel-heart-burst", { includeHiddenElements: true })).toBeTruthy();
    await waitFor(() => expect(app.transport.callsTo("PUT /reels/reel-1/save").length).toBe(1));
  });

  test("a single tap does not save, and a double tap never removes a save", async () => {
    const app = await open({ "GET /reels": json(200, { reels: [reel(1, true), reel(2)], next: null }) });
    const [first, second] = await screen.findAllByTestId("reel-video");
    if (!first || !second) throw new Error("no video layers");
    await fireEvent.press(first, tap);
    await fireEvent.press(first, tap);
    await fireEvent.press(second, tap);
    // Past the double-tap window, so the lone tap has played or paused and is done.
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)));
    expect(screen.getAllByLabelText(copy.saved)).toHaveLength(1);
    expect(app.transport.callsTo("PUT /reels/reel-1/save")).toHaveLength(0);
    expect(app.transport.callsTo("PUT /reels/reel-2/save")).toHaveLength(0);
  });

  test("tapping the show's line opens the show, as the swipe left does", async () => {
    await open({ "GET /reels": json(200, { reels: [reel(1)], next: null }) });
    const line = await screen.findByTestId("reel-show-line");
    expect(line.props.accessibilityHint).toBe(copy.openShow);
    await fireEvent.press(line);
    expect(screen.getByText("event page event-1").props.accessibilityHint).toBe("in view");
    expect(screen.getAllByTestId("reel-show")[0]?.props.importantForAccessibility).toBe("auto");
  });

  test("starting the swipe left mounts the show's page", async () => {
    await open({ "GET /reels": json(200, { reels: [reel(1)], next: null }) });
    const [pager] = await screen.findAllByTestId("reel-page");
    if (!pager) throw new Error("no pager");
    await fireEvent(pager, "scrollBeginDrag", { nativeEvent: { contentOffset: { x: 10, y: 0 } } });
    // Mounted beside the reel, its light stands still until it is in view.
    expect(screen.getByText("event page event-1", { includeHiddenElements: true }).props.accessibilityHint).toBe("out of view");
  });

  test("Android Back on the show returns to the reel instead of leaving the tab", async () => {
    const listen = jest.spyOn(BackHandler, "addEventListener");
    await open({ "GET /reels": json(200, { reels: [reel(1)], next: null }) });
    expect(listen).not.toHaveBeenCalled();
    await fireEvent.press(await screen.findByTestId("reel-show-line"));
    const handler = listen.mock.calls.at(-1)?.[1] as (() => boolean | null | undefined) | undefined;
    if (!handler) throw new Error("no back handler");
    let handled: boolean | null | undefined = false;
    await act(async () => {
      handled = handler();
    });
    expect(handled).toBe(true);
    expect(screen.getAllByTestId("reel-show", { includeHiddenElements: true })[0]?.props.importantForAccessibility).toBe(
      "no-hide-descendants",
    );
    listen.mockRestore();
  });

  test("the embed loads only its own page and never opens the browser by itself", async () => {
    const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await open({ "GET /reels": json(200, { reels: [reel(1)], next: null }) });
    const embed = await firstEmbed();
    const decide = embed.props.onShouldStartLoadWithRequest as (request: { url: string; isTopFrame?: boolean }) => boolean;
    expect(decide({ url: embedUrl(1), isTopFrame: true })).toBe(true);
    // Android's direct path has no isTopFrame.
    expect(decide({ url: "https://www.instagram.com/accounts/login/" })).toBe(false);
    expect(decide({ url: "https://example.com/", isTopFrame: true })).toBe(false);
    expect(openURL).not.toHaveBeenCalled();
    openURL.mockRestore();
  });

  test("a broken embed shows the fallback; Try again loads a fresh embed and the button opens Instagram", async () => {
    const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await open({ "GET /reels": json(200, { reels: [reel(1)], next: null }) });
    // A message from another page, or another word, is ignored.
    await fireEvent(await firstEmbed(), "message", { nativeEvent: { url: "https://example.com/", data: "error" } });
    expect(screen.queryByTestId("reel-fallback")).toBeNull();
    await fireEvent(await firstEmbed(), "message", message(1, "error"));
    expect(screen.getByText(copy.broken)).toBeOnTheScreen();
    expect(screen.queryByTestId("reel-embed", hidden)).toBeNull();
    const [, fallbackLink] = screen.getAllByLabelText(copy.viewOnInstagram);
    if (!fallbackLink) throw new Error("no fallback link");
    await fireEvent.press(fallbackLink);
    expect(openURL).toHaveBeenCalledWith("https://www.instagram.com/reel/CODE1x/");
    await fireEvent.press(screen.getByTestId("reel-retry"));
    expect(screen.queryByTestId("reel-fallback")).toBeNull();
    expect(await firstEmbed()).toBeTruthy();
    openURL.mockRestore();
  });

  // On fake timers the clock moves only when the test says, so a slow machine cannot run into the deadlines while the feed loads.
  const withFakeTimers = async (body: () => Promise<void>) => {
    jest.useFakeTimers();
    faked = true;
    try {
      await body();
      await settle();
    } finally {
      faked = false;
      jest.useRealTimers();
    }
  };

  test("the reel on screen falls back when no frame comes in time, and not once it is ready", () =>
    withFakeTimers(async () => {
      await open({ "GET /reels": json(200, { reels: [reel(1), reel(2)], next: null }) });
      const embed = await firstEmbed();
      const waiting = () => screen.queryAllByTestId("reel-wait", { includeHiddenElements: true }).length;
      expect(waiting()).toBe(2);
      await fireEvent(embed, "message", message(1, "ready"));
      expect(waiting()).toBe(1);
      await act(() => jest.advanceTimersByTimeAsync(EMBED_DEADLINE_MS));
      expect(screen.queryByTestId("reel-fallback")).toBeNull();
    }));

  test("a reel with no first frame falls back after the deadline", () =>
    withFakeTimers(async () => {
      await open({ "GET /reels": json(200, { reels: [reel(1)], next: null }) });
      expect(screen.queryByTestId("reel-fallback")).toBeNull();
      await act(() => jest.advanceTimersByTimeAsync(EMBED_DEADLINE_MS));
      expect(await screen.findByTestId("reel-fallback")).toBeOnTheScreen();
    }));

  test("a dead renderer gets a fresh embed twice, then the fallback", async () => {
    await open({ "GET /reels": json(200, { reels: [reel(1)], next: null }) });
    for (const event of ["renderProcessGone", "contentProcessDidTerminate"]) {
      await fireEvent(await firstEmbed(), event, { nativeEvent: { didCrash: true } });
      expect(screen.queryByTestId("reel-fallback")).toBeNull();
    }
    await fireEvent(await firstEmbed(), "renderProcessGone", { nativeEvent: { didCrash: false } });
    expect(screen.getByTestId("reel-fallback")).toBeOnTheScreen();
  });

  test("the reel credits Instagram with a button that opens the reel there", async () => {
    const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await open({ "GET /reels": json(200, { reels: [reel(1)], next: null }) });
    await fireEvent.press(await screen.findByTestId("reel-credit"));
    expect(openURL).toHaveBeenCalledWith("https://www.instagram.com/reel/CODE1x/");
    openURL.mockRestore();
  });

  test("loads the reel on screen and the next one only, and nothing while the tab is behind", async () => {
    await open({ "GET /reels": json(200, { reels: [reel(1), reel(2), reel(3)], next: null }) });
    expect((await screen.findAllByTestId("reel-embed", hidden)).map((embed) => embed.props.accessibilityHint)).toEqual([
      embedUrl(1),
      embedUrl(2),
    ]);
    clearTestClients();
    await settle();
    await open({ "GET /reels": json(200, { reels: [reel(1), reel(2)], next: null }) }, false);
    expect(await screen.findAllByTestId("reel-page")).not.toHaveLength(0);
    expect(screen.queryByTestId("reel-embed", hidden)).toBeNull();
  });

  test("the next reel buffers only after the one on screen has played a while", () =>
    withFakeTimers(async () => {
      injected.length = 0;
      await open({ "GET /reels": json(200, { reels: [reel(1), reel(2)], next: null }) });
      expect(injected.some((script) => script.includes("__reelPrime = true"))).toBe(false);
      await act(() => jest.advanceTimersByTimeAsync(PRIME_AFTER_MS));
      expect(injected.some((script) => script.includes("__reelWant = 'pause'; window.__reelPrime = true"))).toBe(true);
    }));

  test("the video layer says whether it plays", async () => {
    await open({ "GET /reels": json(200, { reels: [reel(1), reel(2)], next: null }) });
    const [first, second] = await screen.findAllByTestId("reel-video");
    expect(first?.props.accessibilityLabel).toBe(copy.video.playing);
    expect(second?.props.accessibilityLabel).toBe(copy.video.paused);
  });

  test("keeps the reel on screen when a reel is added ahead of it", async () => {
    const app = await open({ "GET /reels": json(200, { reels: [reel(1), reel(2), reel(3)], next: null }) });
    await act(async () => fireEvent.scroll(screen.getByTestId("reels-list"), { nativeEvent: { contentOffset: { x: 0, y: 844 } } }));
    const playingTitle = () => {
      const page = screen.getAllByTestId("reel-page").find((p) => within(p).queryAllByLabelText(copy.video.playing).length > 0);
      return page ? within(page).getByTestId("reel-show-line").props.accessibilityLabel : null;
    };
    expect(playingTitle()).toContain("Event 2");
    app.transport.set("GET /reels", json(200, { reels: [reel(0), reel(1), reel(2), reel(3)], next: null }));
    await act(async () => {
      await app.queryClient.refetchQueries();
    });
    await settle();
    expect(playingTitle()).toContain("Event 2");
  });

  test("save then unsave sends one request at a time and ends unsaved", async () => {
    let releasePut: () => void = () => undefined;
    const put = new Promise<void>((resolve) => {
      releasePut = resolve;
    });
    const app = await open({
      "GET /reels": json(200, { reels: [reel(1)], next: null }),
      "PUT /reels/reel-1/save": async () => {
        await put;
        return { status: 204, text: "", retryAfter: null };
      },
      "DELETE /reels/reel-1/save": { status: 204, text: "", retryAfter: null },
    });
    await fireEvent.press(await screen.findByLabelText(copy.save));
    await fireEvent.press(await screen.findByLabelText(copy.saved));
    await fireEvent.press(await screen.findByLabelText(copy.save));
    await fireEvent.press(await screen.findByLabelText(copy.saved));
    expect(screen.getByLabelText(copy.save)).toBeOnTheScreen();
    expect(app.transport.callsTo("PUT /reels/reel-1/save")).toHaveLength(1);
    expect(app.transport.callsTo("DELETE /reels/reel-1/save")).toHaveLength(0);
    await act(async () => releasePut());
    await waitFor(() => expect(app.transport.callsTo("DELETE /reels/reel-1/save")).toHaveLength(1));
    await settle();
    expect(app.transport.callsTo("PUT /reels/reel-1/save")).toHaveLength(1);
    expect(screen.getByLabelText(copy.save)).toBeOnTheScreen();
  });

  test("a failed next page ends on a page with Try again, which loads it and keeps the reel", async () => {
    const app = await open({
      "GET /reels": [
        json(200, { reels: [reel(1), reel(2)], next: "reel-2" }),
        json(404, { error: { code: "not_found", message: "gone" } }),
      ],
    });
    // The second reel is the last: the list reaches its end and asks for the next page, which fails.
    await act(async () =>
      fireEvent.scroll(screen.getByTestId("reels-list"), {
        nativeEvent: {
          contentOffset: { x: 0, y: 844 },
          contentSize: { width: 390, height: 1688 },
          layoutMeasurement: { width: 390, height: 844 },
        },
      }),
    );
    await settle();
    expect(app.transport.callsTo("GET /reels")).toHaveLength(2);
    expect(await screen.findByText(copy.more.failed)).toBeOnTheScreen();
    app.transport.set("GET /reels", json(200, { reels: [reel(3)], next: null }));
    await fireEvent.press(screen.getByLabelText(copy.more.retry));
    await waitFor(() => expect(screen.queryByText(copy.more.failed)).toBeNull());
    expect(app.transport.callsTo("GET /reels")).toHaveLength(3);
    expect(screen.getByLabelText(copy.video.playing)).toBeOnTheScreen();
    expect(screen.getByText("Event 2")).toBeOnTheScreen();
  });

  test("keeps the error on screen, with the button busy, while Try again waits", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const app = await open({ "GET /reels": json(404, { error: { code: "not_found", message: "x" } }) });
    app.transport.set("GET /reels", () => gate.then(() => json(200, { reels: [], next: null })));
    await fireEvent.press(await screen.findByRole("button", { name: common.retry }));
    await waitFor(() => expect(screen.getByRole("button", { name: common.retry })).toBeBusy());
    expect(screen.queryByLabelText(copy.loading)).toBeNull();
    await act(async () => release());
    expect(await screen.findByText(copy.empty.title)).toBeOnTheScreen();
  });

  test("says so when there are no reels", async () => {
    await open({ "GET /reels": json(200, { reels: [], next: null }) });
    expect(await screen.findByText(copy.empty.title)).toBeOnTheScreen();
  });
});

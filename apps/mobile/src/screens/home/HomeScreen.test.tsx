import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { MeResponse } from "@turnout/contract/app/me";
import { AppState, type AppStateStatus, Linking } from "react-native";
import { areasBody, EVENTS, eventPage } from "@/api/eventFixtures";
import { queryKeys } from "@/api/keys";
import { forgetPlace } from "@/api/location";
import { nativeLocation } from "@/api/locationNative";
import { PREF_KEYS } from "@/api/prefs";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { common } from "@/copy/common";
import { home } from "@/copy/home";
import { search } from "@/copy/search";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { FILTERS_SETTLE_MS, HomeScreen } from "./HomeScreen";

const mockTrack = jest.fn();
jest.mock("@/analytics", () => ({ telemetry: () => ({ start: () => undefined, track: mockTrack, setArea: () => undefined }) }));

// FlashList marks itself loaded from a timer after the first layout. Let that timer run inside act so the update is not stray.
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

afterEach(async () => {
  await settle();
  clearTestClients();
});

async function open(routes: Record<string, RouteReply | RouteReply[]> = {}, me: MeResponse = meFixture({ handle: { state: "approved" } })) {
  const onOpenEvent = jest.fn();
  const onSearch = jest.fn();
  const app = await createTestApp({
    me,
    welcomeSeen: true,
    routes: {
      "GET /api/events": json(200, eventPage(EVENTS)),
      "GET /tools/list_areas": json(200, areasBody()),
      ...routes,
    },
  });
  app.queryClient.setQueryData(queryKeys.me(), me);
  await render(
    <AppProviders deps={app.deps}>
      <HomeScreen onOpenEvent={onOpenEvent} onSearch={onSearch} />
    </AppProviders>,
  );
  await settle();
  return { ...app, onOpenEvent, onSearch };
}

const eventCalls = (app: { transport: { callsTo: (key: string) => { url: string }[] } }) =>
  app.transport.callsTo("GET /api/events").map((call) => new URL(call.url).searchParams);

/** Whether the pull to refresh shows as going on. */
const spinning = () => {
  let element = screen.getByTestId("event-card-monsoon-theory").parent;
  while (element !== null && element.props.refreshControl === undefined) element = element.parent;
  return element?.props.refreshControl.props.refreshing;
};

describe("HomeScreen", () => {
  it("shows the skeleton while the list loads, then the events by day", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await open({
      "GET /api/events": async () => {
        await held;
        return json(200, eventPage(EVENTS));
      },
    });
    expect(screen.getByTestId("home-loading")).toBeOnTheScreen();
    await act(async () => release());
    expect(await screen.findByTestId("event-card-monsoon-theory")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-loading")).toBeNull();
    expect(screen.getByText(home.title)).toBeOnTheScreen();
    expect(screen.getByTestId("event-card-biryani-wars")).toBeOnTheScreen();
  });

  it("asks the catalogue for every listed event and sends no token", async () => {
    const app = await open();
    await screen.findByTestId("event-card-monsoon-theory");
    const [params] = eventCalls(app);
    expect(params?.has("group_eligible")).toBe(false);
    const call = app.transport.callsTo("GET /api/events")[0] as unknown as { headers: Record<string, string> };
    expect(call.headers.authorization).toBeUndefined();
  });

  it("never puts a count of people on a card", async () => {
    await open();
    const card = await screen.findByTestId("event-card-monsoon-theory");
    expect(card.props.accessibilityLabel).not.toMatch(/looking|going|interested|people/i);
  });

  it("lists the areas that have events and hides the empty ones", async () => {
    await open();
    expect(await screen.findByTestId("area-all")).toBeOnTheScreen();
    expect(screen.getByTestId("area-hitec-city")).toBeOnTheScreen();
    expect(screen.getByTestId("area-banjara-hills")).toBeOnTheScreen();
    expect(screen.queryByTestId("area-gachibowli")).toBeNull();
  });

  it("picking an area asks for that area, and All areas goes back", async () => {
    const app = await open();
    await screen.findByTestId("event-card-monsoon-theory");
    await fireEvent.press(screen.getByTestId("area-banjara-hills"));
    await waitFor(() => expect(eventCalls(app).some((p) => p.get("area") === "banjara-hills")).toBe(true));
    await fireEvent.press(screen.getByTestId("area-all"));
    await waitFor(() => expect(eventCalls(app).filter((p) => !p.has("area")).length).toBeGreaterThan(0));
  });

  it("shows a pull as going on until the list is read, and not while it waits for a network", async () => {
    const app = await open();
    await screen.findByTestId("event-card-monsoon-theory");
    let fail: () => void = () => undefined;
    app.transport.set("GET /api/events", [
      () =>
        new Promise((resolve) => {
          fail = () => resolve(new TypeError("Network request failed"));
        }),
      new TypeError("Network request failed"),
    ]);
    await fireEvent(screen.getByTestId("event-card-monsoon-theory"), "refresh");
    await settle();
    expect(spinning()).toBe(true);
    await act(async () => fail());
    await waitFor(() => expect(app.queryClient.getQueryCache().findAll({ fetchStatus: "paused" })).toHaveLength(1), { timeout: 5_000 });
    await settle();
    expect(spinning()).toBe(false);
  });

  describe("Near me", () => {
    const phone = nativeLocation as jest.Mocked<typeof nativeLocation>;
    const openSettings = jest.spyOn(Linking, "openSettings");
    const granted = { status: "granted", canAskAgain: true } as const;
    const place = { "PUT /me/location": json(200, { area: "hitec-city" }) };
    const pill = () => screen.getByTestId("area-near");
    const selected = (id: string) => screen.getByTestId(id).props.accessibilityState.selected;

    beforeEach(() => {
      forgetPlace();
      openSettings.mockReset().mockResolvedValue(undefined);
      phone.requestPermission.mockClear().mockImplementation(async () => {
        phone.permission.mockResolvedValue(granted);
        return granted;
      });
      phone.lastKnown.mockResolvedValue({ lat: 17.450_12, lng: 78.390_04, accuracyM: 20 });
    });
    afterEach(() => {
      phone.permission.mockResolvedValue({ status: "undetermined", canAskAgain: true });
      phone.requestPermission.mockReset().mockResolvedValue({ status: "denied", canAskAgain: false });
      phone.enabled.mockResolvedValue(true);
      phone.lastKnown.mockResolvedValue(null);
    });

    it("asks, then lists 5 km around the rounded place by day with the distance on each card", async () => {
      const app = await open(place);
      await screen.findByTestId("event-card-monsoon-theory");
      await fireEvent.press(screen.getByTestId("area-banjara-hills"));
      await fireEvent.press(pill());
      await waitFor(() => expect(eventCalls(app).at(-1)?.has("lat")).toBe(true));
      expect(phone.requestPermission).toHaveBeenCalledTimes(1);
      expect(Object.fromEntries(eventCalls(app).at(-1) ?? [])).toEqual({ lat: "17.45", lng: "78.39", radius_km: "5", sort: "time" });
      expect(selected("area-near")).toBe(true);
      expect(selected("area-banjara-hills")).toBe(false);
      expect(selected("area-all")).toBe(false);
      expect(screen.getAllByTestId("home-day").length).toBeGreaterThan(0);
      // Only the first fixture has an exact point.
      expect(screen.getAllByText(/^\d+\.\d km$/)).toHaveLength(1);
      expect(screen.getByTestId("event-card-monsoon-theory").props.accessibilityLabel).toContain("1.5 km away");

      await fireEvent.press(screen.getByTestId("area-hitec-city"));
      expect(selected("area-near")).toBe(false);
      await waitFor(() => expect(Object.fromEntries(eventCalls(app).at(-1) ?? [])).toEqual({ area: "hitec-city" }));
      expect(screen.queryByText(/ km$/)).toBeNull();
    });

    it("prints no distance from a reading that may be far off", async () => {
      phone.lastKnown.mockResolvedValue(null);
      phone.current.mockResolvedValueOnce({ lat: 17.450_12, lng: 78.390_04, accuracyM: 3000 });
      const app = await open(place);
      await fireEvent.press(pill());
      await waitFor(() => expect(eventCalls(app).at(-1)?.get("lat")).toBe("17.45"));
      await settle();
      expect(selected("area-near")).toBe(true);
      expect(screen.getByTestId("event-card-monsoon-theory")).toBeOnTheScreen();
      expect(screen.queryByText(/ km$/)).toBeNull();
    });

    describe("once it is on", () => {
      let heard: ((state: AppStateStatus) => void)[] = [];
      const listen = jest.mocked(AppState.addEventListener).getMockImplementation();
      const back = async () => {
        await act(async () => {
          for (const state of ["background", "active"] as const) for (const listener of heard) listener(state);
        });
        await settle();
      };
      /** The person is somewhere else, and the place kept in memory is too old to use. */
      const move = () => {
        forgetPlace();
        phone.lastKnown.mockResolvedValue({ lat: 17.439_9, lng: 78.498_3, accuracyM: 20 });
      };
      const openNear = async () => {
        const app = await open({ ...place, "DELETE /me/location": { status: 204, text: "", retryAfter: null } });
        await fireEvent.press(pill());
        await waitFor(() => expect(eventCalls(app).at(-1)?.get("lng")).toBe("78.39"));
        await settle();
        return app;
      };

      beforeEach(() => {
        heard = [];
        jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
          heard.push(listener as (state: AppStateStatus) => void);
          return { remove: () => undefined };
        });
      });
      afterEach(() => jest.mocked(AppState.addEventListener).mockImplementation(listen));

      it("lists around where the person is now when they come back, and does not count that as a new choice", async () => {
        const app = await openNear();
        const stand = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, FILTERS_SETTLE_MS + 50)));
        mockTrack.mockClear();
        await stand();
        move();
        await back();
        expect(eventCalls(app).at(-1)?.get("lng")).toBe("78.498");
        expect(selected("area-near")).toBe(true);
        await stand();
        expect(mockTrack.mock.calls.filter(([name]) => name === "filters_used")).toHaveLength(1);
      });

      it("finds the person again on a pull to refresh, and reads the same list again when they have not moved", async () => {
        const app = await openNear();
        const pull = async () => {
          await fireEvent(screen.getByTestId("event-card-monsoon-theory"), "refresh");
          await settle();
          return eventCalls(app).map((params) => params.get("lng"));
        };
        expect(await pull()).toEqual([null, "78.39", "78.39"]);
        move();
        // Nothing is asked about the last place: we do not know yet whether we may still read where the person is.
        expect(await pull()).toEqual([null, "78.39", "78.39", "78.498"]);
        phone.permission.mockResolvedValue({ status: "denied", canAskAgain: false });
        expect((await pull()).slice(4)).toEqual([null]);
      });

      it("shows the pull as going on while the phone looks for itself", async () => {
        await openNear();
        forgetPlace();
        let found: () => void = () => undefined;
        phone.lastKnown.mockReturnValue(
          new Promise((resolve) => {
            found = () => resolve({ lat: 17.450_12, lng: 78.390_04, accuracyM: 20 });
          }),
        );
        await fireEvent(screen.getByTestId("event-card-monsoon-theory"), "refresh");
        await settle();
        expect(spinning()).toBe(true);
        await act(async () => found());
        await settle();
        expect(spinning()).toBe(false);
      });

      describe("when the list is old", () => {
        const openOld = async () => {
          const app = await openNear();
          for (const query of app.queryClient.getQueryCache().findAll({ queryKey: ["events", "near"] })) {
            query.setState({ dataUpdatedAt: Date.now() - 6 * 60_000 });
          }
          const before = eventCalls(app).length;
          return {
            app,
            asked: () =>
              eventCalls(app)
                .slice(before)
                .map((params) => params.get("lng")),
          };
        };

        it("reads it again on a return, once it knows the place may be read", async () => {
          const { asked } = await openOld();
          await back();
          expect(asked()).toEqual(["78.39"]);
        });

        it("reads it again around the last place when the phone cannot say where it is", async () => {
          const { asked } = await openOld();
          forgetPlace();
          phone.lastKnown.mockResolvedValue(null);
          await back();
          expect(asked()).toEqual(["78.39"]);
        });

        it("asks nothing about the last place when the person has moved", async () => {
          const { asked } = await openOld();
          move();
          await back();
          expect(asked()).toEqual(["78.498"]);
        });

        it.each([
          ["we may not read it any more", () => phone.permission.mockResolvedValue({ status: "denied", canAskAgain: false })],
          ["the phone cannot say whether we may", () => phone.permission.mockRejectedValue(new Error("no service"))],
        ])("asks nothing about the last place when %s", async (_name, change) => {
          const { asked } = await openOld();
          change();
          await back();
          expect(asked()).not.toContain("78.39");
          expect(selected("area-near")).toBe(false);
        });

        it("asks nothing for a person who signs out while the phone answers", async () => {
          const { app, asked } = await openOld();
          phone.enabled.mockImplementationOnce(async () => {
            app.prefs.clearAll();
            return true;
          });
          await back();
          expect(asked()).toEqual([]);
        });
      });

      it("goes back to all areas when we may not read the place any more", async () => {
        await openNear();
        phone.permission.mockResolvedValue({ status: "denied", canAskAgain: false });
        await back();
        expect(selected("area-near")).toBe(false);
        expect(selected("area-all")).toBe(true);
        expect(screen.queryByText(/ km$/)).toBeNull();
      });

      it("keeps the last place when the phone cannot say where it is", async () => {
        const app = await openNear();
        forgetPlace();
        phone.lastKnown.mockResolvedValue(null);
        await back();
        expect(selected("area-near")).toBe(true);
        expect(eventCalls(app).at(-1)?.get("lng")).toBe("78.39");
      });

      it("takes the note away once the phone finds the person by itself", async () => {
        await openNear();
        forgetPlace();
        phone.lastKnown.mockResolvedValue(null);
        await fireEvent.press(pill());
        expect(await screen.findByText(home.near.not_found)).toBeOnTheScreen();
        move();
        await back();
        expect(selected("area-near")).toBe(true);
        expect(screen.queryByText(home.near.not_found)).toBeNull();
      });

      it("keeps the last list without a network when the person has moved, and lists around them once it is back", async () => {
        const app = await openNear();
        const card = "event-card-monsoon-theory";
        app.transport.set("GET /api/events", new TypeError("Network request failed"));
        move();
        await back();
        expect(eventCalls(app).at(-1)?.get("lng")).toBe("78.498");
        const paused = () => app.queryClient.getQueryCache().findAll({ fetchStatus: "paused" });
        await waitFor(() => expect(paused()).toHaveLength(1), { timeout: 5_000 });
        await settle();
        expect(screen.getByTestId(card)).toBeOnTheScreen();
        expect(screen.queryByText(common.errorOffline)).toBeNull();
        // Another pill has no list to keep.
        await fireEvent.press(screen.getByTestId("area-banjara-hills"));
        expect(await screen.findByText(common.errorOffline, {}, { timeout: 5_000 })).toBeOnTheScreen();
        app.transport.set("GET /api/events", json(200, eventPage(EVENTS)));
        await act(async () => app.deps.connectivity.report(true));
        expect(await screen.findByTestId(card)).toBeOnTheScreen();
      });

      it("asks nothing about the last place when a paused read goes on after the permission is gone", async () => {
        const app = await openNear();
        app.transport.set("GET /api/events", new TypeError("Network request failed"));
        await fireEvent(screen.getByTestId("event-card-monsoon-theory"), "refresh");
        const paused = () => app.queryClient.getQueryCache().findAll({ fetchStatus: "paused" });
        await waitFor(() => expect(paused()).toHaveLength(1), { timeout: 5_000 });
        app.transport.set("GET /api/events", json(200, eventPage(EVENTS)));
        const before = eventCalls(app).length;
        phone.permission.mockResolvedValue({ status: "denied", canAskAgain: false });
        await act(async () => app.deps.connectivity.report(true));
        await settle();
        await back();
        expect(paused()).toHaveLength(0);
        expect(
          eventCalls(app)
            .slice(before)
            .map((params) => params.get("lng")),
        ).not.toContain("78.39");
        expect(selected("area-all")).toBe(true);
      });

      it.each([
        ["is off", () => phone.enabled.mockResolvedValue(false)],
        ["cannot be read", () => phone.permission.mockRejectedValue(new Error("no service"))],
      ])("goes to all areas, not to an error, when a filter is picked and the phone's location %s", async (_name, change) => {
        const app = await openNear();
        change();
        await fireEvent.press(screen.getByTestId("window-weekend"));
        await settle();
        await settle();
        expect(screen.queryByText(common.errorGeneric)).toBeNull();
        expect(selected("area-near")).toBe(false);
        const last = eventCalls(app).at(-1);
        expect([last?.has("lat"), last?.has("from")]).toEqual([false, true]);
      });

      it("does not read the last list again when a filter is picked while a pull looks for the place", async () => {
        const app = await openNear();
        forgetPlace();
        let found: () => void = () => undefined;
        phone.lastKnown.mockReturnValue(
          new Promise((resolve) => {
            found = () => resolve({ lat: 17.450_12, lng: 78.390_04, accuracyM: 20 });
          }),
        );
        await fireEvent(screen.getByTestId("event-card-monsoon-theory"), "refresh");
        await settle();
        await fireEvent.press(screen.getByTestId("window-weekend"));
        await settle();
        const before = eventCalls(app).length;
        await act(async () => found());
        await settle();
        expect(selected("area-near")).toBe(true);
        expect(
          eventCalls(app)
            .slice(before)
            .filter((params) => !params.has("from")),
        ).toEqual([]);
      });

      it("stays on when the permission could not be read for a list that was left", async () => {
        await openNear();
        let fail: () => void = () => undefined;
        phone.permission.mockReturnValueOnce(
          new Promise((_resolve, reject) => {
            fail = () => reject(new Error("no service"));
          }),
        );
        await fireEvent.press(screen.getByTestId("window-weekend"));
        await settle();
        await fireEvent.press(screen.getByTestId("window-upcoming"));
        await settle();
        await act(async () => fail());
        await settle();
        expect(selected("area-near")).toBe(true);
      });

      it("asks nothing about the place a pull was looking for when the permission is gone by then", async () => {
        const app = await openNear();
        forgetPlace();
        let found: () => void = () => undefined;
        phone.lastKnown.mockReturnValue(
          new Promise((resolve) => {
            found = () => resolve({ lat: 17.450_12, lng: 78.390_04, accuracyM: 20 });
          }),
        );
        const before = eventCalls(app).length;
        await fireEvent(screen.getByTestId("event-card-monsoon-theory"), "refresh");
        await settle();
        phone.permission.mockResolvedValue({ status: "denied", canAskAgain: false });
        await back();
        await act(async () => found());
        await settle();
        expect(
          eventCalls(app)
            .slice(before)
            .map((params) => params.get("lng")),
        ).not.toContain("78.39");
        expect(selected("area-all")).toBe(true);
      });

      it("lets an area picked while the phone looks for itself again win", async () => {
        const app = await openNear();
        forgetPlace();
        let found: () => void = () => undefined;
        phone.lastKnown.mockReturnValue(
          new Promise((resolve) => {
            found = () => resolve({ lat: 17.439_9, lng: 78.498_3, accuracyM: 20 });
          }),
        );
        await back();
        await fireEvent.press(screen.getByTestId("area-banjara-hills"));
        await act(async () => found());
        await settle();
        expect(selected("area-banjara-hills")).toBe(true);
        expect(selected("area-near")).toBe(false);
        expect(eventCalls(app).at(-1)?.get("area")).toBe("banjara-hills");
      });
    });

    it("writes the place to no store on the phone", async () => {
      const app = await open(place);
      const writes = [jest.spyOn(app.prefs, "set"), jest.spyOn(app.cacheStore, "set")];
      await fireEvent.press(pill());
      await waitFor(() => expect(app.prefs.getString(PREF_KEYS.locationSent)).toMatch(/^\d+$/));
      // The disk cache is written at most once a second.
      await waitFor(() => expect(app.cacheStore.set).toHaveBeenCalled(), { timeout: 3_000 });
      const written = JSON.stringify(writes.flatMap((spy) => spy.mock.calls));
      expect(written).toContain("monsoon-theory");
      expect(written).not.toContain("78.39");
    });

    it("changes nothing after a fresh no", async () => {
      phone.requestPermission.mockReset().mockResolvedValue({ status: "denied", canAskAgain: false });
      const app = await open();
      await screen.findByTestId("event-card-monsoon-theory");
      await fireEvent.press(pill());
      await waitFor(() => expect(pill().props.accessibilityState.busy).toBe(false));
      expect(phone.requestPermission).toHaveBeenCalledTimes(1);
      expect(openSettings).not.toHaveBeenCalled();
      expect(selected("area-all")).toBe(true);
      expect(eventCalls(app)).toHaveLength(1);
    });

    it("opens the phone's settings when the phone will not ask again", async () => {
      phone.permission.mockResolvedValue({ status: "denied", canAskAgain: false });
      await open();
      await fireEvent.press(pill());
      await waitFor(() => expect(openSettings).toHaveBeenCalledTimes(1));
      expect(phone.requestPermission).not.toHaveBeenCalled();
    });

    it("says when location is off or the place is not found, and the list stays", async () => {
      phone.enabled.mockResolvedValue(false);
      const app = await open();
      await screen.findByTestId("event-card-monsoon-theory");
      await fireEvent.press(pill());
      expect(await screen.findByText(home.near.off)).toBeOnTheScreen();
      expect(phone.requestPermission).not.toHaveBeenCalled();
      phone.enabled.mockResolvedValue(true);
      phone.lastKnown.mockResolvedValue(null);
      await fireEvent.press(pill());
      expect(await screen.findByText(home.near.not_found)).toBeOnTheScreen();
      expect(screen.queryByText(home.near.off)).toBeNull();
      expect(screen.getByTestId("event-card-monsoon-theory")).toBeOnTheScreen();
      expect(eventCalls(app)).toHaveLength(1);
      await fireEvent.press(screen.getByTestId("area-all"));
      expect(screen.queryByText(home.near.not_found)).toBeNull();
    });

    it("lets an area picked while the phone looks for itself win", async () => {
      let found: () => void = () => undefined;
      phone.lastKnown.mockReturnValue(
        new Promise((resolve) => {
          found = () => resolve({ lat: 17.45, lng: 78.39, accuracyM: 20 });
        }),
      );
      const app = await open(place);
      await screen.findByTestId("area-banjara-hills");
      await fireEvent.press(pill());
      expect(pill().props.accessibilityState).toMatchObject({ busy: true, disabled: true });
      await fireEvent.press(screen.getByTestId("area-banjara-hills"));
      expect(pill().props.accessibilityState).toMatchObject({ busy: false });
      await act(async () => found());
      expect(selected("area-banjara-hills")).toBe(true);
      expect(eventCalls(app).some((params) => params.has("lat"))).toBe(false);
    });

    it("stays off when the filters are cleared while the phone looks for itself", async () => {
      let found: () => void = () => undefined;
      phone.lastKnown.mockReturnValue(
        new Promise((resolve) => {
          found = () => resolve({ lat: 17.45, lng: 78.39, accuracyM: 20 });
        }),
      );
      const app = await open({ ...place, "GET /api/events": [json(200, eventPage(EVENTS)), json(200, eventPage([]))] });
      await fireEvent.press(await screen.findByTestId("chip-solo"));
      await screen.findByText(home.empty.narrowedBody);
      await fireEvent.press(pill());
      expect(pill().props.accessibilityState).toMatchObject({ busy: true });
      await fireEvent.press(screen.getByText(home.empty.clear));
      expect(pill().props.accessibilityState).toMatchObject({ busy: false });
      await act(async () => found());
      await settle();
      expect(selected("area-near")).toBe(false);
      expect(selected("area-all")).toBe(true);
      expect(screen.getByTestId("chip-solo").props.accessibilityState).toMatchObject({ selected: false });
      expect(eventCalls(app).some((params) => params.has("lat"))).toBe(false);
    });
  });

  it("keeps the list up while a new area loads, so the screen does not reset", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await open({
      "GET /api/events": [
        json(200, eventPage(EVENTS)),
        async () => {
          await held;
          return json(200, eventPage(EVENTS));
        },
      ],
    });
    await screen.findByTestId("event-card-monsoon-theory");
    await fireEvent.press(screen.getByTestId("area-banjara-hills"));
    expect(screen.queryByTestId("home-loading")).toBeNull();
    expect(screen.getByTestId("event-card-monsoon-theory")).toBeOnTheScreen();
    await act(async () => release());
  });

  it("says so without a network, not the last list under the new pill", async () => {
    const app = await open();
    await screen.findByTestId("event-card-monsoon-theory");
    app.transport.set("GET /api/events", new TypeError("Network request failed"));
    await fireEvent.press(screen.getByTestId("area-banjara-hills"));
    expect(await screen.findByText(common.errorOffline, {}, { timeout: 5_000 })).toBeOnTheScreen();
    expect(screen.queryByTestId("event-card-monsoon-theory")).toBeNull();
    app.transport.set("GET /api/events", json(200, eventPage(EVENTS)));
    await act(async () => app.deps.connectivity.report(true));
    expect(await screen.findByTestId("event-card-monsoon-theory")).toBeOnTheScreen();
  });

  it("opens an event with its id", async () => {
    const { onOpenEvent } = await open();
    await fireEvent.press(await screen.findByTestId("event-card-telugu-standup"));
    expect(onOpenEvent).toHaveBeenCalledWith("telugu-standup");
  });

  it("opens search from the button under the title", async () => {
    const { onSearch } = await open();
    await fireEvent.press(screen.getByRole("button", { name: search.open }));
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it("says so when there are no events, with no filter to clear", async () => {
    await open({ "GET /api/events": json(200, eventPage([])) });
    expect(await screen.findByText(home.empty.title)).toBeOnTheScreen();
    expect(screen.getByText(home.empty.body)).toBeOnTheScreen();
    expect(screen.queryByText(home.empty.clear)).toBeNull();
  });

  it("offers Clear filters when the filters match nothing, and clearing shows everything again", async () => {
    await open({ "GET /api/events": [json(200, eventPage(EVENTS)), json(200, eventPage([])), json(200, eventPage(EVENTS))] });
    await screen.findByTestId("event-card-monsoon-theory");
    await fireEvent.press(screen.getByTestId("area-hitec-city"));
    expect(await screen.findByText(home.empty.narrowedBody)).toBeOnTheScreen();
    await fireEvent.press(screen.getByText(home.empty.clear));
    expect(await screen.findByTestId("event-card-monsoon-theory")).toBeOnTheScreen();
    expect(screen.getByTestId("area-all").props.accessibilityState).toMatchObject({ selected: true });
  });

  it("asks for this weekend's IST dates when the weekend is picked, and offers upcoming when it is empty", async () => {
    const app = await open({ "GET /api/events": [json(200, eventPage(EVENTS)), json(200, eventPage([]))] });
    await screen.findByTestId("event-card-monsoon-theory");
    await fireEvent.press(screen.getByTestId("window-weekend"));
    await waitFor(() => expect(eventCalls(app).some((p) => p.has("from") && p.has("to"))).toBe(true));
    const params = eventCalls(app).find((p) => p.has("from"));
    expect(params?.get("from")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(await screen.findByText(home.empty.weekendBody)).toBeOnTheScreen();
    await fireEvent.press(screen.getByText(home.empty.upcoming));
    expect(screen.getByTestId("window-upcoming").props.accessibilityState).toMatchObject({ selected: true });
  });

  it("sends each tag chip as its facet, one activity at a time", async () => {
    const app = await open();
    await screen.findByTestId("event-card-monsoon-theory");
    await fireEvent.press(screen.getByTestId("chip-solo"));
    await waitFor(() => expect(eventCalls(app).some((p) => p.get("audience") === "solo-friendly")).toBe(true));
    await fireEvent.press(screen.getByTestId("chip-beginner"));
    await waitFor(() =>
      expect(eventCalls(app).some((p) => p.get("skill") === "beginner" && p.get("audience") === "solo-friendly")).toBe(true),
    );
    await fireEvent.press(screen.getByTestId("chip-welcoming"));
    await waitFor(() => expect(eventCalls(app).at(-1)?.get("newcomer_friendly")).toBe("1"));
    await fireEvent.press(screen.getByTestId("chip-running"));
    await fireEvent.press(screen.getByTestId("chip-quiz"));
    await waitFor(() => expect(eventCalls(app).at(-1)?.get("activity")).toBe("quiz"));
    expect(screen.getByTestId("chip-running").props.accessibilityState).toMatchObject({ selected: false });
  });

  it("shows the host name and the newcomer badges on a card", async () => {
    await open();
    const card = await screen.findByTestId("event-card-monsoon-theory");
    expect(card.props.accessibilityLabel).toContain("Hosted by Monsoon Collective");
    expect(card.props.accessibilityLabel).toContain("Solo-friendly, Beginner-friendly");
  });

  it("shows a plain error with Try again, and the retry loads the list", async () => {
    const app = await open({ "GET /api/events": json(400, { error: "bad" }) });
    app.queryClient.setQueryDefaults(queryKeys.eventsList({}), { retry: false });
    await act(() => app.queryClient.invalidateQueries({ queryKey: queryKeys.eventsList({}) }));
    expect(await screen.findByText(common.errorGeneric)).toBeOnTheScreen();
    app.transport.set("GET /api/events", json(200, eventPage(EVENTS)));
    await fireEvent.press(screen.getByText(common.retry));
    expect(await screen.findByTestId("event-card-monsoon-theory")).toBeOnTheScreen();
  });

  it("counts the filters in use by name once a choice has stood for a second, with how many events it found", async () => {
    mockTrack.mockClear();
    const app = await open({ "GET /api/events": json(200, eventPage(EVENTS)) });
    await screen.findByTestId("event-card-monsoon-theory");
    const stand = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, FILTERS_SETTLE_MS + 50)));
    await stand();
    expect(mockTrack).not.toHaveBeenCalled();
    app.transport.set("GET /api/events", json(200, eventPage(EVENTS.slice(0, 2))));
    await fireEvent.press(screen.getByTestId("area-banjara-hills"));
    await fireEvent.press(screen.getByTestId("chip-solo"));
    await stand();
    expect(mockTrack.mock.calls).toEqual([["filters_used", { filters: "area,solo", results: 2 }]]);
    // The same choice read again is not a second use, and no filter at all is none.
    await act(() => app.queryClient.refetchQueries());
    await stand();
    await fireEvent.press(screen.getByTestId("area-all"));
    await fireEvent.press(screen.getByTestId("chip-solo"));
    await stand();
    expect(mockTrack).toHaveBeenCalledTimes(1);
  });

  it("follows the cursor when the list reaches its end", async () => {
    const app = await open({
      "GET /api/events": [json(200, eventPage(EVENTS.slice(0, 2), "c2")), json(200, eventPage(EVENTS.slice(2), null))],
    });
    await screen.findByTestId("event-card-monsoon-theory");
    await waitFor(() => expect(eventCalls(app).some((p) => p.get("cursor") === "c2")).toBe(true));
  });

  it("reads the offline bar from the connection", async () => {
    const app = await open();
    await screen.findByTestId("event-card-monsoon-theory");
    expect(screen.queryByText(common.offlineBar)).toBeNull();
    await act(async () => app.deps.connectivity.report(false));
    expect(screen.getByText(common.offlineBar)).toBeOnTheScreen();
  });
});

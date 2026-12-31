import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { MeResponse } from "@turnout/contract/app/me";
import { NOTICE_VERSION } from "@turnout/contract/app/notice";
import { pressed } from "@turnout/design-tokens";
import { AppState, type AppStateStatus, Linking } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { openInApp } from "@/api/browser";
import { queryKeys } from "@/api/keys";
import { nativeLocation } from "@/api/locationNative";
import { PREF_KEYS } from "@/api/prefs";
import { clearTestClients, json, type RouteReply, tokenPairBody } from "@/api/testing";
import { home } from "@/copy/home";
import { you } from "@/copy/you";
import { passportFixture } from "@/model/passportFixtures";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { YouScreen } from "./YouScreen";

const mockSetConsent = jest.fn();
jest.mock("@/analytics", () => ({
  telemetry: () => ({ start: () => undefined, setConsent: mockSetConsent, track: () => undefined, setArea: () => undefined }),
}));

jest.mock("@/api/browser", () => ({ openInApp: jest.fn(async () => true), openMap: jest.fn(), closeInApp: jest.fn() }));

afterEach(() => {
  clearTestClients();
  mockSetConsent.mockClear();
});

async function open(me: MeResponse, passport: RouteReply = json(200, { stamps: [] })) {
  const onOpen = jest.fn();
  const onSignOut = jest.fn();
  const app = await createTestApp({
    me,
    welcomeSeen: true,
    routes: { "GET /me/passport": passport, "PUT /me/location": json(200, { area: "abids" }) },
  });
  app.queryClient.setQueryData(["me"], me);
  const tab = (front: boolean) => (
    <AppProviders deps={app.deps}>
      <YouScreen front={front} onOpen={onOpen} onSignOut={onSignOut} />
    </AppProviders>
  );
  const { rerender } = await render(tab(true), { wrapper: GestureHandlerRootView });
  return { ...app, onOpen, onSignOut, setFront: (front: boolean) => rerender(tab(front)) };
}

describe("YouScreen", () => {
  it("shows the first name, the notice version and a row for each page", async () => {
    const app = await open(meFixture());
    expect(screen.getByText("Ananya")).toBeOnTheScreen();
    expect(screen.getByText(you.privacy.sub(NOTICE_VERSION))).toBeOnTheScreen();
    for (const [id, target] of [
      ["you-profile", "profile"],
      ["you-notifications", "notifications"],
      ["you-privacy", "privacy"],
      ["you-terms", "terms"],
      ["you-grievance", "grievance"],
      ["you-delete-account", "deleteAccount"],
    ] as const) {
      await fireEvent.press(screen.getByTestId(id));
      expect(app.onOpen).toHaveBeenLastCalledWith(target);
    }
    await fireEvent.press(screen.getByTestId("you-sign-out"));
    expect(app.onSignOut).toHaveBeenCalledTimes(1);
  });

  it("opens the table game on the website, over the app", async () => {
    await open(meFixture());
    await fireEvent.press(screen.getByRole("button", { name: `${you.game.title}, ${you.game.sub}` }));
    expect(jest.mocked(openInApp).mock.calls).toEqual([[expect.stringMatching(/^https?:\/\/[^/]+\/table$/)]]);
  });

  it("has a row for the passport from the first evening, and none before or while it loads", async () => {
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const app = await open(meFixture(), async () => {
      await held;
      return json(200, { stamps: passportFixture(1) });
    });
    expect(screen.queryByTestId("you-passport")).toBeNull();
    answer();
    await fireEvent.press(await screen.findByRole("button", { name: "Your passport, 1 evening" }));
    expect(app.onOpen).toHaveBeenLastCalledWith("passport");
    await screen.unmount();
    const none = await open(meFixture());
    await waitFor(() => expect(none.queryClient.getQueryData(queryKeys.passport())).toEqual([]));
    expect(screen.queryByTestId("you-passport")).toBeNull();
  });

  describe("Location", () => {
    const phone = nativeLocation as jest.Mocked<typeof nativeLocation>;
    const openSettings = jest.spyOn(Linking, "openSettings");
    const on = `${you.location.title}, ${you.location.on}`;
    const off = `${you.location.title}, ${you.location.off}`;
    const row = (label: string) => screen.findByRole("button", { name: label });

    let heard: ((state: AppStateStatus) => void)[] = [];
    const listen = jest.mocked(AppState.addEventListener).getMockImplementation();
    /** The person goes to the phone's settings and comes back. */
    const back = () =>
      act(async () => {
        for (const state of ["background", "active"] as const) for (const listener of heard) listener(state);
      });

    beforeEach(() => {
      openSettings.mockReset().mockResolvedValue(undefined);
      heard = [];
      jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
        heard.push(listener as (state: AppStateStatus) => void);
        return { remove: () => undefined };
      });
    });
    afterEach(() => {
      jest.mocked(AppState.addEventListener).mockImplementation(listen);
      phone.enabled.mockReset().mockResolvedValue(true);
      phone.permission.mockReset().mockResolvedValue({ status: "undetermined", canAskAgain: true });
      phone.requestPermission.mockReset().mockResolvedValue({ status: "denied", canAskAgain: false });
    });

    it("says On when the person and the phone both allow it, and opens the phone's settings", async () => {
      phone.permission.mockResolvedValue({ status: "granted", canAskAgain: true });
      await open(meFixture());
      await fireEvent.press(await row(on));
      await waitFor(() => expect(openSettings).toHaveBeenCalledTimes(1));
      expect(phone.requestPermission).not.toHaveBeenCalled();
    });

    it("says Off to a person who said no on a phone that allows it, and a tap turns it on without the phone's question", async () => {
      phone.permission.mockResolvedValue({ status: "granted", canAskAgain: true });
      const app = await open(meFixture());
      app.deps.localFlags.answerLocation(false);
      await back();
      await fireEvent.press(await row(off));
      expect(await row(on)).toBeOnTheScreen();
      expect(phone.requestPermission).not.toHaveBeenCalled();
      expect(openSettings).not.toHaveBeenCalled();
    });

    it("does not take a tap for the yes of the next person on this phone", async () => {
      phone.permission.mockResolvedValue({ status: "granted", canAskAgain: true });
      const app = await open(meFixture());
      app.transport.set("POST /auth/sign-out", { status: 204, text: "", retryAfter: null });
      app.deps.localFlags.answerLocation(false);
      await back();
      await row(off);
      let answer: () => void = () => undefined;
      phone.enabled.mockReturnValueOnce(
        new Promise((resolve) => {
          answer = () => resolve(true);
        }),
      );
      await fireEvent.press(await row(off));
      await act(async () => {
        await app.deps.session.signOut();
        await app.deps.session.signIn(tokenPairBody("member-2", "next", 15 * 60_000, Date.now()));
        answer();
      });
      await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
      expect(app.prefs.getString(PREF_KEYS.locationAnswer)).toBeUndefined();
      expect(openSettings).not.toHaveBeenCalled();
    });

    it("asks the phone's question when it was never asked, then says On", async () => {
      phone.requestPermission.mockImplementation(async () => {
        phone.permission.mockResolvedValue({ status: "granted", canAskAgain: true });
        return { status: "granted", canAskAgain: true };
      });
      await open(meFixture());
      await fireEvent.press(await row(off));
      expect(await row(on)).toBeOnTheScreen();
      expect(openSettings).not.toHaveBeenCalled();
    });

    it("stays Off after a fresh no, and opens the phone's settings once the phone will not ask again", async () => {
      phone.requestPermission.mockImplementation(async () => {
        phone.permission.mockResolvedValue({ status: "denied", canAskAgain: false });
        return { status: "denied", canAskAgain: false };
      });
      await open(meFixture());
      await fireEvent.press(await row(off));
      await waitFor(() => expect(phone.requestPermission).toHaveBeenCalledTimes(1));
      expect(openSettings).not.toHaveBeenCalled();
      // A row takes one press at a time.
      await act(() => new Promise((resolve) => setTimeout(resolve, pressed.againMs)));
      await fireEvent.press(await row(off));
      await waitFor(() => expect(openSettings).toHaveBeenCalledTimes(1));
      expect(phone.requestPermission).toHaveBeenCalledTimes(1);
    });

    it("says location is off for the whole phone, opens nothing, and the note goes once it is on", async () => {
      phone.permission.mockResolvedValue({ status: "granted", canAskAgain: true });
      phone.enabled.mockResolvedValue(false);
      await open(meFixture());
      await fireEvent.press(await row(off));
      expect(await screen.findByText(home.near.off)).toBeOnTheScreen();
      expect(openSettings).not.toHaveBeenCalled();
      expect(phone.requestPermission).not.toHaveBeenCalled();
      phone.enabled.mockResolvedValue(true);
      await back();
      expect(await row(on)).toBeOnTheScreen();
      expect(screen.queryByText(home.near.off)).toBeNull();
    });

    it("says On when the person turned on Near me in another tab", async () => {
      phone.permission.mockResolvedValue({ status: "granted", canAskAgain: true });
      const app = await open(meFixture());
      app.deps.localFlags.answerLocation(false);
      await back();
      await row(off);
      await app.setFront(false);
      app.deps.localFlags.answerLocation(true);
      await app.setFront(true);
      expect(await row(on)).toBeOnTheScreen();
    });

    it("reads the phone again when the person comes back from its settings", async () => {
      phone.permission.mockResolvedValue({ status: "denied", canAskAgain: false });
      await open(meFixture());
      expect(await row(off)).toBeOnTheScreen();
      phone.permission.mockResolvedValue({ status: "granted", canAskAgain: true });
      await back();
      expect(await row(on)).toBeOnTheScreen();
    });
  });

  // The handle row, the women-only switch, blocked people, safety and how matching works left with go-together.
  it("has no go-together rows, and no stopped line for a stopped member", async () => {
    await open(meFixture({ status: "stopped" }));
    for (const id of ["you-social", "you-women-only", "you-blocked", "you-safety", "you-how-matching", "you-stopped"]) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
  });

  it("turns usage data off for PostHog, and on again", async () => {
    const app = await open(meFixture());
    app.prefs.set(PREF_KEYS.usageConsent, "1");
    await fireEvent(screen.getByTestId("you-usage"), "valueChange", false);
    expect(mockSetConsent).toHaveBeenLastCalledWith(false);
    await fireEvent(screen.getByTestId("you-usage"), "valueChange", true);
    expect(mockSetConsent).toHaveBeenLastCalledWith(true);
  });
});

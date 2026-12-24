import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { BackHandler } from "react-native";
import { PREF_KEYS } from "@/api/prefs";
import { SECRET_KEYS } from "@/api/secureStorage";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { deleteAccount as copy } from "@/copy/deleteAccount";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { moments } from "@/ui/moments";
import { DeleteAccountScreen } from "./DeleteAccountScreen";

afterEach(() => clearTestClients());

const CHALLENGE = { challengeId: "challenge-1", expiresAt: "2099-01-01T00:00:00.000Z" };

async function open(routes: Record<string, RouteReply | RouteReply[]> = {}) {
  const onBack = jest.fn();
  const clearImages = jest.fn(async () => {});
  const app = await createTestApp({
    me: meFixture(),
    welcomeSeen: true,
    acceptedNotice: "2026-10-26",
    routes: { "POST /me/delete-code": json(200, CHALLENGE), ...routes },
    clearImages,
  });
  app.queryClient.setQueryData(["me"], meFixture());
  await render(
    <AppProviders deps={app.deps}>
      <DeleteAccountScreen onBack={onBack} />
    </AppProviders>,
  );
  return { ...app, onBack, clearImages };
}

async function toCode() {
  await fireEvent.press(await screen.findByTestId("delete-continue"));
  await fireEvent.press(screen.getByTestId("delete-send"));
  await screen.findByTestId("delete-code");
}

describe("DeleteAccountScreen", () => {
  it("explains what goes and what stays, and lists the phone hash only as kept if banned", async () => {
    await open();
    expect(await screen.findByText(copy.title)).toBeOnTheScreen();
    for (const line of copy.erased) expect(screen.getByText(`•  ${line}`)).toBeOnTheScreen();
    for (const line of copy.kept) expect(screen.getByText(`•  ${line}`)).toBeOnTheScreen();
    expect(copy.kept.filter((line) => /phone number/i.test(line))).toHaveLength(1);
  });

  it("changes nothing until the code is sent, and the code goes to the number ending in the last four digits", async () => {
    const app = await open();
    await fireEvent.press(await screen.findByTestId("delete-continue"));
    expect(screen.getByText(copy.confirm.body("0123"))).toBeOnTheScreen();
    expect(app.transport.callsTo("POST /me/delete-code")).toHaveLength(0);
    await fireEvent.press(screen.getByTestId("delete-send"));
    await screen.findByTestId("delete-code");
    expect(app.transport.callsTo("POST /me/delete-code")).toHaveLength(1);
    expect(app.transport.callsTo("DELETE /me")).toHaveLength(0);
  });

  it("Android Back steps back through the flow, and leaves only from the first step", async () => {
    type Handler = Parameters<typeof BackHandler.addEventListener>[1];
    const handlers = new Set<Handler>();
    jest.spyOn(BackHandler, "addEventListener").mockImplementation((_event, handler) => {
      handlers.add(handler);
      return { remove: () => void handlers.delete(handler) };
    });
    // The newest listener runs first; false hands Back to the navigator, which leaves the screen.
    const pressBack = () =>
      act(() => [...handlers].reverse().some((handler) => handler({ type: "hardwareBackPress", timeStamp: 0 }) === true));
    const app = await open();
    await toCode();
    expect(await pressBack()).toBe(true);
    expect(screen.getByTestId("delete-confirm")).toBeOnTheScreen();
    expect(await pressBack()).toBe(true);
    expect(screen.getByTestId("delete-explain")).toBeOnTheScreen();
    expect(await pressBack()).toBe(false);
    expect(app.onBack).not.toHaveBeenCalled();
    jest.restoreAllMocks();
  });

  it("keeping the account leaves with nothing sent", async () => {
    const app = await open();
    await fireEvent.press(await screen.findByTestId("delete-continue"));
    await fireEvent.press(screen.getByTestId("delete-keep"));
    expect(app.onBack).toHaveBeenCalled();
    expect(app.transport.callsTo("POST /me/delete-code")).toHaveLength(0);
  });

  it("deletes with the right code, then this phone forgets everything and starts at Welcome", async () => {
    const app = await open({ "DELETE /me": { status: 204, text: "", retryAfter: null } });
    await toCode();
    await fireEvent.changeText(screen.getByTestId("delete-code-field"), "123456");
    await act(async () => undefined);
    const [call] = app.transport.callsTo("DELETE /me");
    expect(JSON.parse(String(call?.body))).toEqual({ challengeId: CHALLENGE.challengeId, code: "123456" });
    expect(await app.secure.get(SECRET_KEYS.refreshToken)).toBeNull();
    expect(app.prefs.getString(PREF_KEYS.userId)).toBeUndefined();
    expect(app.prefs.getString(PREF_KEYS.welcomeSeen)).toBeUndefined();
    expect(app.prefs.getString(PREF_KEYS.acceptedNotice)).toBeUndefined();
    expect(app.deps.localFlags.getSnapshot()).toEqual({
      welcomeSeen: false,
      acceptedNotice: null,
      usageAnswer: null,
      locationAsked: false,
    });
    expect(app.queryClient.getQueryData(["me"])).toBeUndefined();
    expect(app.clearImages).toHaveBeenCalledTimes(1);
  });

  it("stops showing the deleting state when this phone cannot finish forgetting", async () => {
    const app = await open({ "DELETE /me": { status: 204, text: "", retryAfter: null } });
    jest.spyOn(app.secure, "remove").mockRejectedValueOnce(new Error("keychain fault"));
    await toCode();
    await fireEvent.changeText(screen.getByTestId("delete-code-field"), "123456");
    await act(async () => undefined);
    expect(await screen.findByText(copy.errors.server)).toBeOnTheScreen();
    expect(screen.getByTestId("delete-code-field")).toBeEnabled();
  });

  it("a wrong code leaves the account as it was and says how many tries are left", async () => {
    const app = await open({
      "DELETE /me": json(400, { error: { code: "invalid_code", message: "No." } }),
    });
    await toCode();
    await fireEvent.changeText(screen.getByTestId("delete-code-field"), "000000");
    await act(async () => undefined);
    expect(await screen.findByText(copy.errors.wrong(4))).toBeOnTheScreen();
    expect(await app.secure.get(SECRET_KEYS.refreshToken)).not.toBeNull();
    expect(app.prefs.getString(PREF_KEYS.welcomeSeen)).toBe("1");
    expect(app.clearImages).not.toHaveBeenCalled();
  });

  describe("a refused code", () => {
    const field = () => screen.getByTestId("delete-code-field-input");
    const type = (text: string) => fireEvent.changeText(field(), text);
    const boxes = () =>
      [0, 1, 2, 3, 4, 5]
        .map((i) => screen.getByTestId(`delete-code-field-box-${i}`, { includeHiddenElements: true }))
        .map((box) => within(box).queryByText(/\d/, { includeHiddenElements: true })?.props.children ?? "")
        .join("");
    let buzz: jest.SpyInstance;
    beforeEach(() => {
      buzz = jest.spyOn(moments, "error").mockImplementation(() => undefined);
    });
    afterEach(() => buzz.mockRestore());

    it("stays on screen, buzzes once and is never sent twice", async () => {
      const app = await open({ "DELETE /me": json(400, { error: { code: "invalid_code", message: "No." } }) });
      await toCode();
      await type("111111");
      expect(await screen.findByText(copy.errors.wrong(4))).toBeOnTheScreen();
      expect(boxes()).toBe("111111");
      await type("1111111");
      expect(boxes()).toBe("1");
      await type("111111");
      expect(screen.getByText(copy.errors.wrong(4))).toBeOnTheScreen();
      expect(app.transport.callsTo("DELETE /me")).toHaveLength(1);
      expect(buzz).toHaveBeenCalledTimes(1);
      await type("222222");
      expect(await screen.findByText(copy.errors.wrong(3))).toBeOnTheScreen();
      expect(app.transport.callsTo("DELETE /me")).toHaveLength(2);
    });

    it("another failure clears the digits, so no tap or late key deletes the account", async () => {
      const app = await open({ "DELETE /me": new Error("down") });
      await toCode();
      await type("482913");
      expect(await screen.findByText(copy.errors.offline)).toBeOnTheScreen();
      expect(boxes()).toBe("");
      await fireEvent.press(field());
      await type("4829137");
      expect(boxes()).toBe("7");
      expect(app.transport.callsTo("DELETE /me")).toHaveLength(1);
      expect(buzz).not.toHaveBeenCalled();
    });

    it("the keyboard stays up while the account is being deleted", async () => {
      await open({ "DELETE /me": () => new Promise(() => {}) });
      await toCode();
      await type("482913");
      await type("48291");
      expect(field().props.value).toBe("482913");
      expect(field().props.editable).not.toBe(false);
    });
  });

  it("says plainly when the code could not be sent, and stays on the question", async () => {
    await open({ "POST /me/delete-code": json(500, { error: { code: "server_error", message: "No." } }) });
    await fireEvent.press(await screen.findByTestId("delete-continue"));
    await fireEvent.press(screen.getByTestId("delete-send"));
    expect(await screen.findByText(copy.errors.server)).toBeOnTheScreen();
    expect(screen.getByTestId("delete-confirm")).toBeOnTheScreen();
  });

  describe("the code step", () => {
    const advance = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
    beforeEach(() => jest.useFakeTimers({ now: Date.parse("2026-10-28T10:00:00.000Z") }));
    afterEach(() => jest.useRealTimers());

    it("waits 30 seconds before a new code can be sent, and counts down", async () => {
      const app = await open();
      await toCode();
      const resend = screen.getByTestId("delete-resend");
      expect(resend.props.accessibilityState.disabled).toBe(true);
      expect(screen.getByText(copy.code.resendIn(30))).toBeOnTheScreen();
      await fireEvent.press(resend);
      expect(app.transport.callsTo("POST /me/delete-code")).toHaveLength(1);
      await advance(30_000);
      expect(screen.getByTestId("delete-resend").props.accessibilityState.disabled).toBe(false);
      await fireEvent.press(screen.getByTestId("delete-resend"));
      expect(app.transport.callsTo("POST /me/delete-code")).toHaveLength(2);
    });

    it("says when WhatsApp could not deliver the code, and lets a new one go at once", async () => {
      const app = await open({ "GET /auth/otp/challenge-1": json(200, { deliveryStatus: "failed" }) });
      await toCode();
      await advance(3_100);
      expect(app.transport.callsTo("GET /auth/otp/challenge-1")).toHaveLength(1);
      expect(screen.getByText(copy.code.notDelivered)).toBeOnTheScreen();
      expect(screen.getByTestId("delete-resend").props.accessibilityState.disabled).toBe(false);
    });

    it("checks a code handed over twice in the same moment only once", async () => {
      const app = await open({ "DELETE /me": () => new Promise(() => {}) });
      await toCode();
      await act(async () => {
        const field = screen.getByTestId("delete-code-field");
        fireEvent.changeText(field, "123456");
        fireEvent.changeText(field, "123456");
      });
      expect(app.transport.callsTo("DELETE /me")).toHaveLength(1);
    });
  });
});

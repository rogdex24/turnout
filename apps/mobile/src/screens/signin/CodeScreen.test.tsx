import { act, fireEvent, screen, within } from "@testing-library/react-native";
import { NOTICE_VERSION } from "@turnout/contract/app/notice";
import * as Clipboard from "expo-clipboard";
import { SECRET_KEYS } from "@/api/secureStorage";
import { json, type RouteReply, tokenPairBody } from "@/api/testing";
import { signin } from "@/copy/signin";
import { moments } from "@/ui/moments";
import { CodeScreen } from "./CodeScreen";
import { SAMPLE_LABEL } from "./fixtures";
import { mountSignIn, TEST_PHONE } from "./testHarness";

jest.mock("expo-clipboard", () => ({ getStringAsync: jest.fn() }));

const SENT_AT = new Date("2026-10-28T10:00:00.000Z").getTime();
const errorBody = (code: string) => ({ error: { code, message: code } });
const status = (deliveryStatus: string) => json(200, { deliveryStatus });
const NEW_CODE = { challengeId: "c-2", expiresAt: "2026-10-28T10:20:00.000Z" };

async function open(routes: Record<string, RouteReply | RouteReply[]> = {}) {
  const onChangeNumber = jest.fn();
  const app = await mountSignIn(<CodeScreen onChangeNumber={onChangeNumber} />, {
    routes: { "GET /auth/otp/c-1": status("sent"), ...routes },
    challenge: { phone: TEST_PHONE, challengeId: "c-1", sentAt: SENT_AT, resendOpensAt: SENT_AT + 30_000, expiresAt: SENT_AT + 600_000 },
  });
  await app.whatsapp.startHandshake();
  return { ...app, onChangeNumber };
}

const typeCode = (text: string) => fireEvent.changeText(screen.getByTestId("code-field-input"), text);
const advance = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  jest.useFakeTimers({ now: SENT_AT });
  (Clipboard.getStringAsync as jest.Mock).mockReset();
});
afterEach(() => jest.useRealTimers());

describe("CodeScreen", () => {
  test("names the number the code went to and says WhatsApp", async () => {
    await open();
    expect(screen.getByText(signin.code.lead(SAMPLE_LABEL))).toBeOnTheScreen();
    expect(signin.code.lead("x")).toContain("WhatsApp");
  });

  test("six typed digits check the code and sign in", async () => {
    const { transport, secure } = await open({ "POST /auth/otp/verify": json(200, tokenPairBody("u-1", "a", 900_000, SENT_AT)) });
    await typeCode("482913");
    const [call] = transport.callsTo("POST /auth/otp/verify");
    expect(JSON.parse(String(call?.body))).toMatchObject({
      challengeId: "c-1",
      phone: TEST_PHONE,
      code: "482913",
      noticeVersion: NOTICE_VERSION,
    });
    expect(await secure.get(SECRET_KEYS.refreshToken)).not.toBeNull();
  });

  test("five digits wait", async () => {
    const { transport } = await open();
    await typeCode("48291");
    expect(transport.callsTo("POST /auth/otp/verify")).toHaveLength(0);
  });

  test("a code from WhatsApp one-tap fills the boxes and signs in", async () => {
    const { transport, whatsapp } = await open({ "POST /auth/otp/verify": json(200, tokenPairBody("u-1", "a", 900_000, SENT_AT)) });
    await act(async () => whatsapp.deliver("135790"));
    expect(JSON.parse(String(transport.callsTo("POST /auth/otp/verify")[0]?.body))).toMatchObject({ code: "135790" });
  });

  test("paste takes the six digits from the clipboard", async () => {
    (Clipboard.getStringAsync as jest.Mock).mockResolvedValue("Your code is 246810");
    const { transport } = await open({ "POST /auth/otp/verify": json(200, tokenPairBody("u-1", "a", 900_000, SENT_AT)) });
    await fireEvent.press(screen.getByTestId("paste-code"));
    expect(JSON.parse(String(transport.callsTo("POST /auth/otp/verify")[0]?.body))).toMatchObject({ code: "246810" });
  });

  test("paste with nothing useful says so and sends nothing", async () => {
    (Clipboard.getStringAsync as jest.Mock).mockResolvedValue("hello");
    const { transport } = await open();
    await fireEvent.press(screen.getByTestId("paste-code"));
    expect(screen.getByText(signin.code.pasteEmpty)).toBeOnTheScreen();
    expect(transport.callsTo("POST /auth/otp/verify")).toHaveLength(0);
  });

  test("typing, pasting and WhatsApp autofill in the same batch only verify once", async () => {
    (Clipboard.getStringAsync as jest.Mock).mockResolvedValue("246810");
    const { transport, whatsapp } = await open({ "POST /auth/otp/verify": () => new Promise(() => {}) });
    await act(async () => {
      // The events arrive before React has committed the checking state.
      const pasted = fireEvent.press(screen.getByTestId("paste-code"));
      const typed = typeCode("482913");
      whatsapp.deliver("135790");
      await Promise.all([pasted, typed]);
    });
    expect(transport.callsTo("POST /auth/otp/verify")).toHaveLength(1);
  });

  test.each(["change-number", "back", "unmount"])("a verification response after %s cannot sign in", async (exit) => {
    const reply = json(200, tokenPairBody("u-1", "a", 900_000, SENT_AT));
    let finish = () => {};
    const pending = new Promise<typeof reply>((resolve) => {
      finish = () => resolve(reply);
    });
    const { transport, secure } = await open({ "POST /auth/otp/verify": () => pending });
    await typeCode("482913");
    expect(transport.callsTo("POST /auth/otp/verify")).toHaveLength(1);
    if (exit === "unmount") await screen.unmount();
    else await fireEvent.press(screen.getByTestId(exit));
    await act(async () => finish());
    expect(await secure.get(SECRET_KEYS.refreshToken)).toBeNull();
  });

  test("changing number during the keychain write discards the verified pair", async () => {
    const { secure, deps } = await open({ "POST /auth/otp/verify": json(200, tokenPairBody("u-1", "a", 900_000, SENT_AT)) });
    const write = secure.set;
    let finish = () => {};
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const set = jest.spyOn(secure, "set").mockImplementation(async (key, value) => {
      await pending;
      await write(key, value);
    });
    await typeCode("482913");
    expect(set).toHaveBeenCalledWith(SECRET_KEYS.refreshToken, expect.any(String));
    await fireEvent.press(screen.getByTestId("change-number"));
    await act(async () => finish());
    expect(deps.session.getState().status).toBe("signed_out");
    expect(await secure.get(SECRET_KEYS.refreshToken)).toBeNull();
  });

  test("a wrong code counts the tries left and clears the boxes", async () => {
    await open({ "POST /auth/otp/verify": json(401, errorBody("invalid_code")) });
    await typeCode("111111");
    expect(screen.getByText(signin.code.wrong(4))).toBeOnTheScreen();
    expect(screen.getByTestId("code-field-input").props.value).toBe("");
  });

  describe("a refused code", () => {
    const box = (i: number) => screen.getByTestId(`code-field-box-${i}`, { includeHiddenElements: true });
    const shown = () =>
      [0, 1, 2, 3, 4, 5].map((i) => within(box(i)).queryByText(/\d/, { includeHiddenElements: true })?.props.children ?? "");
    const verifies = (app: Awaited<ReturnType<typeof open>>) =>
      app.transport.callsTo("POST /auth/otp/verify").map((call) => JSON.parse(String(call.body)).code);
    const wrong = { "POST /auth/otp/verify": json(400, errorBody("invalid_code")) };
    let buzz: jest.SpyInstance;
    beforeEach(() => {
      buzz = jest.spyOn(moments, "error").mockImplementation(() => undefined);
    });
    afterEach(() => buzz.mockRestore());

    test("stays on screen, buzzes once, and the next key starts a new code", async () => {
      const app = await open(wrong);
      await typeCode("482913");
      expect(shown().join("")).toBe("482913");
      expect(buzz).toHaveBeenCalledTimes(1);
      await typeCode("7");
      expect(shown().join("")).toBe("7");
      expect(screen.queryByText(signin.code.wrong(4))).toBeNull();
      expect(verifies(app)).toEqual(["482913"]);
    });

    test("is never sent again by a late key, by typing it again or by pasting it", async () => {
      (Clipboard.getStringAsync as jest.Mock).mockResolvedValue("111111");
      const app = await open(wrong);
      await typeCode("111111");
      // The phone had not emptied the field yet when the next keys landed.
      await typeCode("1111111");
      await typeCode("11111111");
      expect(shown().join("")).toBe("11");
      await typeCode("11111");
      await typeCode("111111");
      expect(shown().join("")).toBe("111111");
      expect(screen.getByText(signin.code.wrong(4))).toBeOnTheScreen();
      await fireEvent.press(screen.getByTestId("paste-code"));
      await fireEvent.press(screen.getByTestId("code-field-input"));
      expect(screen.getByText(signin.code.wrong(4))).toBeOnTheScreen();
      expect(verifies(app)).toEqual(["111111"]);
      expect(buzz).toHaveBeenCalledTimes(1);
    });

    test("gives way to Paste and to the WhatsApp code, which are checked", async () => {
      (Clipboard.getStringAsync as jest.Mock).mockResolvedValue("246810");
      const app = await open(wrong);
      await typeCode("111111");
      await fireEvent.press(screen.getByTestId("paste-code"));
      await act(async () => app.whatsapp.deliver("135790"));
      expect(verifies(app)).toEqual(["111111", "246810", "135790"]);
      expect(screen.getByText(signin.code.wrong(2))).toBeOnTheScreen();
    });

    test("is forgotten when a new code is sent, which may be the same digits", async () => {
      const app = await open({ ...wrong, "POST /auth/otp": json(200, NEW_CODE), "GET /auth/otp/c-2": status("sent") });
      await typeCode("111111");
      await advance(61_000);
      await fireEvent.press(screen.getByTestId("send-again"));
      expect(shown().join("")).toBe("");
      await typeCode("111111");
      expect(verifies(app)).toEqual(["111111", "111111"]);
    });

    test("does not buzz after the person left the step", async () => {
      const reply = json(400, errorBody("invalid_code"));
      let finish = () => {};
      const pending = new Promise<typeof reply>((resolve) => {
        finish = () => resolve(reply);
      });
      await open({ "POST /auth/otp/verify": () => pending });
      await typeCode("111111");
      await fireEvent.press(screen.getByTestId("change-number"));
      await act(async () => finish());
      expect(buzz).not.toHaveBeenCalled();
    });

    test("a failure that is not about the code clears the boxes, and the same digits typed again are checked", async () => {
      const app = await open({
        "POST /auth/otp/verify": [new Error("down"), json(200, tokenPairBody("u-1", "a", 900_000, SENT_AT))],
      });
      await typeCode("482913");
      expect(screen.getByText(signin.code.offline)).toBeOnTheScreen();
      expect(shown().join("")).toBe("");
      expect(buzz).not.toHaveBeenCalled();
      // A press on the boxes only gives them focus.
      await fireEvent.press(screen.getByTestId("code-field-input"));
      expect(verifies(app)).toEqual(["482913"]);
      for (let n = 1; n <= 6; n += 1) await typeCode("482913".slice(0, n));
      expect(verifies(app)).toEqual(["482913", "482913"]);
      expect(await app.secure.get(SECRET_KEYS.refreshToken)).not.toBeNull();
    });

    test("a session that ends while the step is still up takes a newly sent code", async () => {
      const app = await open({
        "POST /auth/otp/verify": json(200, tokenPairBody("u-1", "a", 900_000, SENT_AT)),
        "POST /auth/otp": json(200, NEW_CODE),
        "GET /auth/otp/c-2": status("sent"),
      });
      await typeCode("482913");
      await act(() => app.deps.session.endLocal());
      await advance(61_000);
      await fireEvent.press(screen.getByTestId("send-again"));
      await typeCode("135790");
      expect(verifies(app)).toEqual(["482913", "135790"]);
    });
  });

  test("the keyboard stays up while the code is checked, and typing then does nothing", async () => {
    await open({ "POST /auth/otp/verify": () => new Promise(() => {}) });
    await typeCode("482913");
    await typeCode("48291");
    const input = screen.getByTestId("code-field-input");
    expect(input.props.editable).not.toBe(false);
    expect(input.props.value).toBe("482913");
    expect(screen.getByText(signin.code.checking)).toBeOnTheScreen();
  });

  test("the message changes in place, so a live region says it", async () => {
    let finish = () => {};
    const reply = json(400, errorBody("invalid_code"));
    const pending = new Promise<typeof reply>((resolve) => {
      finish = () => resolve(reply);
    });
    await open({ "POST /auth/otp/verify": () => pending });
    await typeCode("482913");
    const line = screen.getByTestId("code-message");
    expect(line).toHaveTextContent(signin.code.checking);
    await act(async () => finish());
    expect(line).toHaveTextContent(signin.code.wrong(4));
    expect(line.props.accessibilityLiveRegion).toBe("polite");
  });

  test("the fifth wrong code cancels it and offers a new one at once", async () => {
    await open({ "POST /auth/otp/verify": json(401, errorBody("invalid_code")) });
    for (let i = 1; i <= 5; i += 1) await typeCode(String(i).repeat(6));
    expect(screen.getByText(signin.code.tooManyTries)).toBeOnTheScreen();
    expect(screen.getByText(signin.code.notThereYet)).toBeOnTheScreen();
  });

  test("a refusal says the same sentence as on the phone step", async () => {
    await open({ "POST /auth/otp/verify": json(403, errorBody("sign_in_unavailable")) });
    await typeCode("111111");
    expect(screen.getByText("We can't sign you in with this number.")).toBeOnTheScreen();
  });

  test("Not there yet? is hidden for a minute, then Send again asks for a new code", async () => {
    const { transport } = await open({ "POST /auth/otp": json(200, NEW_CODE), "GET /auth/otp/c-2": status("sent") });
    expect(screen.queryByText(signin.code.notThereYet)).toBeNull();
    await advance(59_000);
    expect(screen.queryByText(signin.code.notThereYet)).toBeNull();
    await advance(2_000);
    expect(screen.getByText(signin.code.notThereYet)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("send-again"));
    expect(transport.callsTo("POST /auth/otp")).toHaveLength(1);
    expect(screen.getByText(signin.code.resent)).toBeOnTheScreen();
  });

  test("Send again waits 30 seconds, or the Retry-After when that is longer", async () => {
    await open({ "POST /auth/otp": json(429, errorBody("rate_limited"), "90") });
    await advance(61_000);
    await fireEvent.press(screen.getByTestId("send-again"));
    expect(screen.getByText(signin.code.wait(90))).toBeOnTheScreen();
    expect(screen.getByText(signin.code.sendAgainIn(90))).toBeOnTheScreen();
  });

  test("asks the server about the code every 3 seconds, for 2 minutes", async () => {
    const { transport } = await open();
    await advance(2_900);
    expect(transport.callsTo("GET /auth/otp/c-1")).toHaveLength(0);
    await advance(200);
    expect(transport.callsTo("GET /auth/otp/c-1")).toHaveLength(1);
    await advance(117_000);
    expect(transport.callsTo("GET /auth/otp/c-1")).toHaveLength(39);
    await advance(30_000);
    expect(transport.callsTo("GET /auth/otp/c-1")).toHaveLength(39);
  });

  test("undeliverable shows that the number is not on WhatsApp, with Change number only", async () => {
    const { onChangeNumber } = await open({ "GET /auth/otp/c-1": status("undeliverable") });
    await advance(3_100);
    expect(screen.getByRole("header", { name: signin.code.notOnWhatsApp.title.replace("\n", " ") })).toBeOnTheScreen();
    expect(screen.queryByTestId("code-field")).toBeNull();
    expect(screen.queryByTestId("paste-code")).toBeNull();
    expect(screen.queryByTestId("send-again")).toBeNull();
    await fireEvent.press(screen.getByTestId("change-number"));
    expect(onChangeNumber).toHaveBeenCalledTimes(1);
  });

  test("a failed delivery says the code did not arrive and offers Send again early", async () => {
    await open({ "GET /auth/otp/c-1": status("failed") });
    await advance(3_100);
    expect(screen.getByText(signin.code.notDelivered)).toBeOnTheScreen();
    expect(screen.getByTestId("send-again")).toBeOnTheScreen();
  });

  test("a poll that fails while offline is tried again", async () => {
    const { transport } = await open({ "GET /auth/otp/c-1": [new Error("down"), status("sent")] });
    await advance(6_100);
    expect(transport.callsTo("GET /auth/otp/c-1")).toHaveLength(2);
    expect(screen.getByTestId("code-field")).toBeOnTheScreen();
  });

  test("the back button and Change number both go back", async () => {
    const { onChangeNumber } = await open();
    await fireEvent.press(screen.getByTestId("back"));
    await fireEvent.press(screen.getByTestId("change-number"));
    expect(onChangeNumber).toHaveBeenCalledTimes(2);
  });
});

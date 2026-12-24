import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { json, type RouteReply } from "@/api/testing";
import { signin } from "@/copy/signin";
import { PhoneScreen } from "./PhoneScreen";
import { mountSignIn, TEST_NATIONAL, TEST_PHONE } from "./testHarness";

const CHALLENGE = { challengeId: "c-1", expiresAt: "2026-10-28T10:10:00.000Z" };
const errorBody = (code: string) => ({ error: { code, message: code } });

async function open(routes: Record<string, RouteReply> = {}, installed: boolean | null = true) {
  const onSent = jest.fn();
  const app = await mountSignIn(<PhoneScreen onSent={onSent} />, { routes, installed });
  return { ...app, onSent };
}

const type = (text: string) => fireEvent.changeText(screen.getByTestId("phone-input"), text);
const send = () => fireEvent.press(screen.getByTestId("send-code"));

describe("PhoneScreen", () => {
  test("the copy names WhatsApp", async () => {
    await open();
    expect(screen.getByText(signin.phone.lead)).toBeOnTheScreen();
    expect(signin.phone.lead).toContain("WhatsApp");
  });

  test.each([
    ["starts with 5", `5${TEST_NATIONAL.slice(1)}`, signin.phone.errors.wrong("91")],
    ["has nine digits", TEST_NATIONAL.slice(0, 9), signin.phone.errors.short("91")],
    ["is empty", "", signin.phone.errors.empty],
  ])("a number that %s is not sent, and the line says why", async (_name, text, line) => {
    const { transport, onSent } = await open();
    await type(text);
    await send();
    expect(screen.getByText(line)).toBeOnTheScreen();
    expect(transport.callsTo("POST /auth/otp")).toHaveLength(0);
    expect(onSent).not.toHaveBeenCalled();
  });

  test("ten digits starting 6 to 9 ask for a code with +91 and move on", async () => {
    const { transport, onSent, whatsapp } = await open({ "POST /auth/otp": json(200, CHALLENGE) });
    await type(TEST_NATIONAL);
    await send();
    const [call] = transport.callsTo("POST /auth/otp");
    expect(JSON.parse(String(call?.body))).toMatchObject({ phone: TEST_PHONE });
    // The tick is drawn first, and Done on the keyboard does not send a second code meanwhile.
    expect(onSent).not.toHaveBeenCalled();
    await fireEvent(screen.getByTestId("phone-input"), "submitEditing");
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
    expect(transport.callsTo("POST /auth/otp")).toHaveLength(1);
    expect(whatsapp.handshakes()).toBe(1);
  });

  test("while the code is sent the keyboard stays, typing does nothing and only one request goes", async () => {
    const { transport } = await open({ "POST /auth/otp": () => new Promise(() => {}) });
    await type(TEST_NATIONAL);
    const typed = screen.getByTestId("phone-input").props.value;
    const { onSubmitEditing } = screen.getByTestId("phone-input").props;
    await act(async () => {
      // Both land before React has drawn the busy button.
      onSubmitEditing();
      onSubmitEditing();
    });
    await fireEvent(screen.getByTestId("phone-input"), "submitEditing");
    expect(transport.callsTo("POST /auth/otp")).toHaveLength(1);
    await type("9");
    const input = screen.getByTestId("phone-input");
    expect(input.props.value).toBe(typed);
    expect(input.props.editable).not.toBe(false);
    expect(input.props.accessibilityState).toEqual({ busy: true });
    // The keyboard's own Done key would close it otherwise.
    expect(input.props.submitBehavior).toBe("submit");
  });

  test("a failed send lets the number be changed and sent again", async () => {
    const { transport } = await open({ "POST /auth/otp": json(502, errorBody("otp_send_failed")) });
    await type(TEST_NATIONAL);
    await send();
    await type(TEST_NATIONAL);
    await send();
    expect(transport.callsTo("POST /auth/otp")).toHaveLength(2);
  });

  test("typing keeps digits only and drops a pasted +91", async () => {
    await open();
    await type(`+91 ${TEST_NATIONAL}`);
    expect(screen.getByTestId("phone-input").props.value.replace(/\D/g, "")).toBe(TEST_NATIONAL);
  });

  test("the tick shows when the number is whole and goes when it is not", async () => {
    await open();
    await type(TEST_NATIONAL.slice(0, 9));
    expect(screen.queryByTestId("phone-complete")).toBeNull();
    await type(TEST_NATIONAL);
    expect(screen.getByTestId("phone-complete")).toBeOnTheScreen();
  });

  test("a full number typed with its plus moves the country and is sent as it is", async () => {
    const { transport } = await open({ "POST /auth/otp": json(200, CHALLENGE) });
    await type("+12025550104");
    expect(screen.getByTestId("phone-input").props.value).toBe("202 555 0104");
    expect(screen.getByRole("button", { name: signin.phone.country("United States", "1") })).toBeOnTheScreen();
    await send();
    expect(JSON.parse(String(transport.callsTo("POST /auth/otp")[0]?.body))).toMatchObject({ phone: "+12025550104" });
  });

  test("a country is searched and picked: the sheet goes, the number is read as that country's and has the keyboard again", async () => {
    const { transport } = await open({ "POST /auth/otp": json(200, CHALLENGE) });
    await fireEvent.press(screen.getByRole("button", { name: signin.phone.country("India", "91") }));
    expect(screen.getByRole("button", { name: "India, plus 91", selected: true })).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByTestId("country-search"), "austral");
    expect(screen.queryByTestId("country-IN")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Australia, plus 61" }));
    expect(screen.queryByTestId("country-sheet")).toBeNull();
    expect(screen.getByRole("button", { name: signin.phone.country("Australia", "61") })).toBeOnTheScreen();
    await type("0491 570 006");
    await send();
    expect(JSON.parse(String(transport.callsTo("POST /auth/otp")[0]?.body))).toMatchObject({ phone: "+61491570006" });
  });

  test("a search that finds nothing says so, and closing the sheet keeps the country and the digits", async () => {
    await open();
    await type(TEST_NATIONAL);
    await fireEvent.press(screen.getByTestId("phone-country"));
    await fireEvent.changeText(screen.getByTestId("country-search"), "zzz");
    expect(screen.getByText(signin.countries.none)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("country-search-clear"));
    expect(screen.getByTestId("country-IN")).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("country-scrim"));
    expect(screen.queryByTestId("country-sheet")).toBeNull();
    expect(screen.getByTestId("phone-country").props.accessibilityLabel).toBe(signin.phone.country("India", "91"));
    expect(screen.getByTestId("phone-input").props.value.replace(/\D/g, "")).toBe(TEST_NATIONAL);
  });

  test("a refusal says one thing, whatever the reason", async () => {
    const { onSent } = await open({ "POST /auth/otp": json(403, errorBody("sign_in_unavailable")) });
    await type(TEST_NATIONAL);
    await send();
    expect(screen.getByText("We can't sign you in with this number.")).toBeOnTheScreen();
    expect(onSent).not.toHaveBeenCalled();
  });

  test("a rate limit shows the wait from Retry-After", async () => {
    await open({ "POST /auth/otp": json(429, errorBody("rate_limited"), "120") });
    await type(TEST_NATIONAL);
    await send();
    expect(screen.getByText(signin.phone.errors.wait(120))).toBeOnTheScreen();
  });

  test("a failed send cancels the handshake, so a late code is ignored", async () => {
    const { whatsapp } = await open({ "POST /auth/otp": json(502, errorBody("otp_send_failed")) });
    const heard = jest.fn();
    whatsapp.onCode(heard);
    await type(TEST_NATIONAL);
    await send();
    whatsapp.deliver("123456");
    expect(heard).not.toHaveBeenCalled();
    expect(screen.getByText(signin.phone.errors.couldNotSend)).toBeOnTheScreen();
  });

  test("a phone with no WhatsApp app is told the code can go to another phone", async () => {
    await open({}, false);
    expect(screen.getByText("We'll send the code on WhatsApp. It can be on another phone.")).toBeOnTheScreen();
  });

  test("a phone with WhatsApp gets the short help line", async () => {
    await open({}, true);
    expect(screen.getByText(signin.phone.help)).toBeOnTheScreen();
  });
});

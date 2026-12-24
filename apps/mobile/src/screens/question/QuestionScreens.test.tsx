import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { nativeLocation } from "@/api/locationNative";
import { type KeyValueStore, PREF_KEYS } from "@/api/prefs";
import { clearTestClients } from "@/api/testing";
import { question } from "@/copy/question";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp } from "@/providers/testing";
import { LocationScreen } from "./LocationScreen";
import { UsageScreen } from "./UsageScreen";

// The app makes one sender for its one store. Here each test has a store of its own, so each gets its own sender, with no key in it.
jest.mock("@/analytics", () => {
  const { createTelemetry } = jest.requireActual<typeof import("@/analytics/telemetry")>("@/analytics/telemetry");
  return {
    telemetry: (prefs: KeyValueStore) => createTelemetry({ config: {}, prefs } as Parameters<typeof createTelemetry>[0]),
    reportError: () => undefined,
  };
});

const ask = nativeLocation.requestPermission as jest.Mock;
const permission = nativeLocation.permission as jest.Mock;

afterEach(() => {
  clearTestClients();
  ask.mockClear();
  permission.mockReset().mockResolvedValue({ status: "undetermined", canAskAgain: true });
});

async function open(Screen: () => React.JSX.Element) {
  const app = await createTestApp({ unanswered: true });
  await render(
    <AppProviders deps={app.deps}>
      <Screen />
    </AppProviders>,
  );
  return app;
}

describe("the usage question", () => {
  it.each([
    ["usage-yes", "1", true],
    ["usage-no", "0", false],
  ])("%s is stored and moves the gate", async (button, stored, answer) => {
    const app = await open(UsageScreen);
    expect(app.deps.localFlags.getSnapshot().usageAnswer).toBeNull();
    await fireEvent.press(screen.getByTestId(button));
    expect(app.prefs.getString(PREF_KEYS.usageConsent)).toBe(stored);
    expect(app.deps.localFlags.getSnapshot().usageAnswer).toBe(answer);
  });

  it("gives both answers the same button", async () => {
    await open(UsageScreen);
    expect(screen.getByTestId("usage-yes").props.className).toBe(screen.getByTestId("usage-no").props.className);
  });
});

describe("the location question", () => {
  it("has one button, as Apple asks of a screen before the phone's own question", async () => {
    await open(LocationScreen);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByTestId("location-no")).toBeNull();
    expect(screen.getByText(question.location.note)).toBeOnTheScreen();
  });

  describe.each([
    ["allows it already, from the person before", { status: "granted", canAskAgain: true }],
    ["will not ask again", { status: "denied", canAskAgain: false }],
  ])("on a phone that %s", (_name, answer) => {
    beforeEach(() => permission.mockResolvedValue(answer));

    it("has two equal buttons and does not say the phone asks next", async () => {
      await open(LocationScreen);
      expect(await screen.findAllByRole("button")).toHaveLength(2);
      expect(screen.getByTestId("location-yes").props.className).toBe(screen.getByTestId("location-no").props.className);
      expect(screen.queryByText(/asks you next/)).toBeNull();
    });

    it.each([
      ["location-yes", "1"],
      ["location-no", "0"],
    ])("%s is stored and moves the gate, and the phone asks nothing", async (button, stored) => {
      const app = await open(LocationScreen);
      await fireEvent.press(await screen.findByTestId(button));
      await waitFor(() => expect(app.deps.localFlags.getSnapshot().locationAsked).toBe(true));
      expect(app.prefs.getString(PREF_KEYS.locationAnswer)).toBe(stored);
      expect(ask).not.toHaveBeenCalled();
    });
  });

  it("shows neither form until the phone has said which one it is", async () => {
    let say: (answer: { status: string; canAskAgain: boolean }) => void = () => undefined;
    permission.mockReturnValue(
      new Promise((resolve) => {
        say = resolve;
      }),
    );
    await open(LocationScreen);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    await act(async () => say({ status: "granted", canAskAgain: true }));
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });

  it("has both answers when the phone could not say what it allows, since it may ask nothing", async () => {
    permission.mockRejectedValue(new Error("no service"));
    await open(LocationScreen);
    expect(await screen.findAllByRole("button")).toHaveLength(2);
    expect(screen.queryByText(/asks you next/)).toBeNull();
  });

  it.each([
    ["allows it by now", async () => ({ status: "granted", canAskAgain: true })],
    ["will not ask any more", async () => ({ status: "denied", canAskAgain: false })],
    ["cannot say", async () => Promise.reject(new Error("no service"))],
  ])("Continue is no yes when the phone %s: it brings up both answers", async (_name, later) => {
    const app = await open(LocationScreen);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    permission.mockImplementation(later);
    await fireEvent.press(screen.getByTestId("location-yes"));
    expect(await screen.findByTestId("location-no")).toBeOnTheScreen();
    expect(ask).not.toHaveBeenCalled();
    expect(app.prefs.getString(PREF_KEYS.locationAnswer)).toBeUndefined();
    await fireEvent.press(screen.getByTestId("location-no"));
    expect(app.prefs.getString(PREF_KEYS.locationAnswer)).toBe("0");
  });

  it("reads the permission once for Continue, so it cannot change before the phone's question", async () => {
    const app = await open(LocationScreen);
    permission
      .mockResolvedValueOnce({ status: "undetermined", canAskAgain: true })
      .mockResolvedValue({ status: "granted", canAskAgain: true });
    await fireEvent.press(screen.getByTestId("location-yes"));
    await waitFor(() => expect(app.deps.localFlags.getSnapshot().locationAsked).toBe(true));
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("keeps a no that was given while Continue was still reading the permission", async () => {
    permission.mockRejectedValueOnce(new Error("no service"));
    const app = await open(LocationScreen);
    let say: (answer: { status: string; canAskAgain: boolean }) => void = () => undefined;
    permission.mockReturnValueOnce(
      new Promise((resolve) => {
        say = resolve;
      }),
    );
    await fireEvent.press(await screen.findByTestId("location-yes"));
    await fireEvent.press(screen.getByTestId("location-no"));
    await act(async () => say({ status: "undetermined", canAskAgain: true }));
    expect(app.prefs.getString(PREF_KEYS.locationAnswer)).toBe("0");
    expect(ask).not.toHaveBeenCalled();
  });

  it("Continue asks the phone's question, waits for it, and moves on whatever the answer", async () => {
    let close: (answer: { status: string; canAskAgain: boolean }) => void = () => undefined;
    ask.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          close = resolve;
        }),
    );
    const app = await open(LocationScreen);
    await fireEvent.press(screen.getByText(question.location.yes));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("location-yes").props.accessibilityState).toMatchObject({ busy: true });
    expect(app.deps.localFlags.getSnapshot().locationAsked).toBe(false);
    await act(async () => close({ status: "denied", canAskAgain: false }));
    expect(app.deps.localFlags.getSnapshot().locationAsked).toBe(true);
  });
});

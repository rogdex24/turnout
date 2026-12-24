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

afterEach(() => {
  clearTestClients();
  ask.mockClear();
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
    expect(app.prefs.getString(PREF_KEYS.analyticsConsent)).toBe(stored);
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

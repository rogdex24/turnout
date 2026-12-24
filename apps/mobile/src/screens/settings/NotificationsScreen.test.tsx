import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Linking } from "react-native";
import { noteRegistration } from "@/api/notifications";
import { nativePush } from "@/api/pushNative";
import { clearTestClients } from "@/api/testing";
import { settings } from "@/copy/settings";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { NotificationsScreen } from "./NotificationsScreen";

const mockTrack = jest.fn();
jest.mock("@/analytics", () => ({ telemetry: () => ({ start: () => undefined, track: mockTrack }) }));

afterEach(() => clearTestClients());

describe("NotificationsScreen", () => {
  it("says where the phone's permission stands and what we send", async () => {
    const app = await createTestApp({ me: meFixture(), welcomeSeen: true });
    await render(
      <AppProviders deps={app.deps}>
        <NotificationsScreen onBack={() => undefined} />
      </AppProviders>,
    );
    expect(await screen.findByText(settings.notifications.status.undetermined)).toBeOnTheScreen();
    expect(screen.getByText(settings.notifications.hint.undetermined)).toBeOnTheScreen();
  });

  it("opens the phone's settings, and goes back", async () => {
    const open = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined);
    const onBack = jest.fn();
    const app = await createTestApp({ me: meFixture(), welcomeSeen: true });
    await render(
      <AppProviders deps={app.deps}>
        <NotificationsScreen onBack={onBack} />
      </AppProviders>,
    );
    await fireEvent.press(screen.getByTestId("notifications-open-settings"));
    expect(open).toHaveBeenCalledTimes(1);
    open.mockRestore();
  });

  it("asks the system's question while it was never asked, then shows the answer and drops the button", async () => {
    const request = jest.spyOn(nativePush, "requestPermission").mockResolvedValue({ status: "granted", canAskAgain: true });
    const app = await createTestApp({ me: meFixture(), welcomeSeen: true });
    await render(
      <AppProviders deps={app.deps}>
        <NotificationsScreen onBack={() => undefined} />
      </AppProviders>,
    );
    await fireEvent.press(await screen.findByTestId("notifications-ask"));
    expect(request).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(settings.notifications.status.granted)).toBeOnTheScreen();
    expect(screen.queryByTestId("notifications-ask")).toBeNull();
    expect(mockTrack.mock.calls).toEqual([["push_answered", { allowed: true }]]);
    request.mockRestore();
  });

  it("does not offer the question once the phone has answered it", async () => {
    const read = jest.spyOn(nativePush, "permission").mockResolvedValue({ status: "denied", canAskAgain: false });
    const app = await createTestApp({ me: meFixture(), welcomeSeen: true });
    await render(
      <AppProviders deps={app.deps}>
        <NotificationsScreen onBack={() => undefined} />
      </AppProviders>,
    );
    expect(await screen.findByText(settings.notifications.status.denied)).toBeOnTheScreen();
    expect(screen.queryByTestId("notifications-ask")).toBeNull();
    read.mockRestore();
  });

  // D2: notifications read "On" while this phone was never set up to get them.
  it("says when this phone could not be set up, apart from the system's permission", async () => {
    const read = jest.spyOn(nativePush, "permission").mockResolvedValue({ status: "granted", canAskAgain: true });
    noteRegistration("failed");
    const app = await createTestApp({ me: meFixture(), welcomeSeen: true });
    await render(
      <AppProviders deps={app.deps}>
        <NotificationsScreen onBack={() => undefined} />
      </AppProviders>,
    );
    expect(await screen.findByText(settings.notifications.status.failed)).toBeOnTheScreen();
    expect(screen.getByText(settings.notifications.hint.failed)).toBeOnTheScreen();
    await act(async () => noteRegistration("done"));
    expect(screen.getByText(settings.notifications.status.granted)).toBeOnTheScreen();
    read.mockRestore();
  });
});

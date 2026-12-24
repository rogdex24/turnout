import { fireEvent, render, screen } from "@testing-library/react-native";
import type { MeResponse } from "@turnout/contract/app/me";
import { NOTICE_VERSION } from "@turnout/contract/app/notice";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { PREF_KEYS } from "@/api/prefs";
import { clearTestClients } from "@/api/testing";
import { you } from "@/copy/you";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { YouScreen } from "./YouScreen";

const mockSetConsent = jest.fn();
jest.mock("@/analytics", () => ({ telemetry: () => ({ start: () => undefined, setConsent: mockSetConsent }) }));

afterEach(() => {
  clearTestClients();
  mockSetConsent.mockClear();
});

async function open(me: MeResponse) {
  const onOpen = jest.fn();
  const onSignOut = jest.fn();
  const app = await createTestApp({ me, welcomeSeen: true });
  app.queryClient.setQueryData(["me"], me);
  await render(
    <AppProviders deps={app.deps}>
      <YouScreen onOpen={onOpen} onSignOut={onSignOut} />
    </AppProviders>,
    { wrapper: GestureHandlerRootView },
  );
  return { ...app, onOpen, onSignOut };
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

  // The handle row, the women-only switch, blocked people, safety and how matching works left with go-together.
  it("has no go-together rows, and no stopped line for a stopped member", async () => {
    await open(meFixture({ status: "stopped" }));
    for (const id of ["you-social", "you-women-only", "you-blocked", "you-safety", "you-how-matching", "you-stopped"]) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
  });

  it("turns usage data off for PostHog, and on again", async () => {
    const app = await open(meFixture());
    app.prefs.set(PREF_KEYS.analyticsConsent, "1");
    await fireEvent(screen.getByTestId("you-usage"), "valueChange", false);
    expect(mockSetConsent).toHaveBeenLastCalledWith(false);
    await fireEvent(screen.getByTestId("you-usage"), "valueChange", true);
    expect(mockSetConsent).toHaveBeenLastCalledWith(true);
  });
});

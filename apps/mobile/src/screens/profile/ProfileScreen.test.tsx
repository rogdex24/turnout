import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { MeResponse } from "@turnout/contract/app/me";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { queryKeys } from "@/api/keys";
import { clearTestClients, json } from "@/api/testing";
import { invite } from "@/copy/invite";
import { profile } from "@/copy/profile";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture, type TestAppOptions } from "@/providers/testing";
import { Stage } from "@/ui/fx/Stage";
import { newMember } from "./fixtures";
import { ProfileScreen } from "./ProfileScreen";

afterEach(() => clearTestClients());

async function open(me: MeResponse, routes: TestAppOptions["routes"] = {}, onBack?: () => void) {
  const app = await createTestApp({ me, welcomeSeen: true, routes });
  app.queryClient.setQueryData(queryKeys.me(), me);
  await render(
    <AppProviders deps={app.deps}>
      <ProfileScreen onBack={onBack} />
    </AppProviders>,
  );
  return app;
}

const writes = (app: Awaited<ReturnType<typeof open>>) => app.transport.calls.filter((c) => c.method === "PATCH");

describe("ProfileScreen, onboarding", () => {
  it("asks for a first name only, and sends nothing without one", async () => {
    const app = await open(newMember());
    expect(screen.queryByTestId("photo-tile")).toBeNull();
    expect(screen.queryByTestId("gender-woman")).toBeNull();
    await fireEvent.press(screen.getByTestId("save"));
    expect(screen.getByText(profile.firstName.errors.required)).toBeOnTheScreen();
    expect(writes(app)).toHaveLength(0);
  });

  it("clears the error as soon as the person edits the name", async () => {
    await open(newMember());
    await fireEvent.press(screen.getByTestId("save"));
    await fireEvent.changeText(screen.getByTestId("first-name"), "A");
    expect(screen.queryByText(profile.firstName.errors.required)).toBeNull();
  });

  it("sends the first name alone and the cached me completes", async () => {
    const done = meFixture({ profile: { firstName: "Ananya", gender: null, photo: null } });
    const app = await open(newMember(), { "PATCH /me/profile": json(200, done) });
    await fireEvent.changeText(screen.getByTestId("first-name"), " Ananya ");
    await fireEvent.press(screen.getByTestId("save"));
    await waitFor(() => expect(app.queryClient.getQueryData<MeResponse>(queryKeys.me())?.profile.firstName).toBe("Ananya"));
    expect(JSON.parse(String(writes(app)[0]?.body))).toEqual({ firstName: "Ananya" });
  });

  it("has no back button in onboarding", async () => {
    await open(newMember());
    expect(screen.queryByTestId("back")).toBeNull();
  });
});

describe("ProfileScreen on the stage, the last step of signing up", () => {
  it("prints the name on the invite as it is typed, and in Settings there is no invite", async () => {
    const app = await createTestApp({ me: newMember(), welcomeSeen: true });
    app.queryClient.setQueryData(queryKeys.me(), newMember());
    await render(
      <AppProviders deps={app.deps}>
        <Stage>
          <ProfileScreen />
        </Stage>
      </AppProviders>,
      { wrapper: GestureHandlerRootView },
    );
    expect(screen.getByLabelText(invite.cardEmpty)).toBeOnTheScreen();
    expect(screen.getByText(profile.lead)).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByTestId("first-name"), "Ananya");
    expect(screen.getByLabelText(invite.cardLabel("Ananya"))).toBeOnTheScreen();
    await screen.unmount();
    await open(meFixture(), {}, jest.fn());
    expect(screen.queryByTestId("invite-card")).toBeNull();
  });
});

describe("ProfileScreen, the server says no", () => {
  it("puts a refused name under the name", async () => {
    await open(newMember(), { "PATCH /me/profile": json(400, { error: { code: "validation", message: "no" } }) });
    await fireEvent.changeText(screen.getByTestId("first-name"), "Ananya");
    await fireEvent.press(screen.getByTestId("save"));
    expect(await screen.findByText(profile.firstName.errors.rejected)).toBeOnTheScreen();
  });

  it("says offline above Save when nothing could be sent", async () => {
    await open(newMember(), { "PATCH /me/profile": new Error("dead network") });
    await fireEvent.changeText(screen.getByTestId("first-name"), "Ananya");
    await fireEvent.press(screen.getByTestId("save"));
    expect(await screen.findByText(profile.errors.offline)).toBeOnTheScreen();
  });
});

describe("ProfileScreen in Settings", () => {
  it("shows the stored name and says Saved without calling the server when nothing changed", async () => {
    const app = await open(meFixture(), {}, jest.fn());
    expect(screen.getByTestId("first-name").props.value).toBe("Ananya");
    await fireEvent.press(screen.getByTestId("save"));
    expect(screen.getByTestId("saved")).toBeOnTheScreen();
    expect(writes(app)).toHaveLength(0);
  });

  it("has a back button when given a way back", async () => {
    const onBack = jest.fn();
    await open(meFixture(), {}, onBack);
    await fireEvent.press(screen.getByTestId("back"));
    expect(onBack).toHaveBeenCalled();
  });
});

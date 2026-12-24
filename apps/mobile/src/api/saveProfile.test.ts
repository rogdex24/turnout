import type { QueryClient } from "@tanstack/react-query";
import type { MeResponse } from "@turnout/contract/app/me";
import { isApiError } from "../model/apiError";
import type { SaveStep } from "../model/profileForm";
import { meFixture } from "../providers/testing";
import { createApiClient } from "./client";
import { createConnectivity } from "./connectivity";
import { queryKeys } from "./keys";
import { runSave, SaveError } from "./saveProfile";
import { clearTestClients, json, type RouteReply, routedTransport, testQueryClient } from "./testing";

afterEach(() => clearTestClients());

const PROFILE: SaveStep = { call: "profile", body: { firstName: "Ananya" } };

function setup(routes: Record<string, RouteReply | RouteReply[]>, start: MeResponse = meFixture()) {
  const net = routedTransport(routes);
  const api = createApiClient({
    origin: "http://test.local",
    session: {
      accessToken: async () => "tok",
      refreshAfterUnauthorised: async () => null,
      signOut: async () => undefined,
      endings: () => 0,
    },
    connectivity: createConnectivity(),
    transport: net.transport,
  });
  const queryClient: QueryClient = testQueryClient();
  queryClient.setQueryData(queryKeys.me(), start);
  const cachedMe = () => queryClient.getQueryData<MeResponse>(queryKeys.me());
  return { net, env: { api, queryClient }, cachedMe };
}

describe("runSave", () => {
  it("sends the first name alone and keeps the cached me current", async () => {
    const empty = meFixture({ profile: { firstName: null, gender: null, photo: null } });
    const { net, env, cachedMe } = setup(
      { "PATCH /me/profile": json(200, meFixture({ profile: { firstName: "Ananya", gender: null, photo: null } })) },
      empty,
    );
    await runSave(env, [PROFILE]);
    expect(JSON.parse(String(net.calls[0]?.body))).toEqual({ firstName: "Ananya" });
    expect(cachedMe()?.profile.firstName).toBe("Ananya");
  });

  it("names the step a refusal came from", async () => {
    const { env } = setup({ "PATCH /me/profile": json(400, { error: { code: "validation", message: "no" } }) });
    const failure = await runSave(env, [PROFILE]).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(SaveError);
    expect((failure as SaveError).step).toBe("profile");
  });

  it("says offline as an api error on the step that could not go", async () => {
    const { env } = setup({ "PATCH /me/profile": new Error("dead network") });
    const failure = await runSave(env, [PROFILE]).catch((error: unknown) => error);
    expect(isApiError((failure as SaveError).reason)).toBe(true);
    expect((failure as SaveError).reason.kind).toBe("offline");
  });
});

import type { MeResponse } from "@turnout/contract/app/me";
import {
  type Gate,
  type GateFlags,
  type GateInput,
  onboardingStep,
  profileComplete,
  resolveGate,
  type SessionPhase,
  stepFinished,
} from "./gates";

/** Every mix of the six facts, by counting through their bits. */
const flagSets: GateFlags[] = Array.from({ length: 2 ** 6 }, (_, bits) => {
  const on = (bit: number) => (bits & (1 << bit)) !== 0;
  return {
    signedIn: on(0),
    welcomeSeen: on(1),
    noticeAccepted: on(2),
    usageAnswered: on(3),
    profileComplete: on(4),
    locationAnswered: on(5),
  };
});

const expected = (f: GateFlags) => {
  if (!f.signedIn) return !f.welcomeSeen ? "welcome" : !f.noticeAccepted ? "notice" : !f.usageAnswered ? "usage" : "sign_in";
  if (!f.noticeAccepted) return "notice";
  if (!f.usageAnswered) return "usage";
  if (!f.profileComplete) return "profile";
  return f.locationAnswered ? "done" : "location";
};

describe("onboardingStep", () => {
  test.each(flagSets)("%j", (flags) => {
    expect(onboardingStep(flags)).toBe(expected(flags));
  });

  test("the notice and then the usage question come before the phone screen", () => {
    const signedOut = { signedIn: false, welcomeSeen: true, profileComplete: false, locationAnswered: false };
    expect(onboardingStep({ ...signedOut, noticeAccepted: false, usageAnswered: false })).toBe("notice");
    expect(onboardingStep({ ...signedOut, noticeAccepted: true, usageAnswered: false })).toBe("usage");
    expect(onboardingStep({ ...signedOut, noticeAccepted: true, usageAnswered: true })).toBe("sign_in");
  });

  test("a signed in member who has not answered sees each question once", () => {
    const base = { signedIn: true, welcomeSeen: true, noticeAccepted: true, profileComplete: true };
    expect(onboardingStep({ ...base, usageAnswered: false, locationAnswered: false })).toBe("usage");
    expect(onboardingStep({ ...base, usageAnswered: true, locationAnswered: false })).toBe("location");
    expect(onboardingStep({ ...base, usageAnswered: true, locationAnswered: true })).toBe("done");
  });

  test("a signed in member only needs the notice again when the version moved", () => {
    const base = { signedIn: true, welcomeSeen: false, profileComplete: true, usageAnswered: true, locationAnswered: true };
    expect(onboardingStep({ ...base, noticeAccepted: true })).toBe("done");
    expect(onboardingStep({ ...base, noticeAccepted: false })).toBe("notice");
  });
});

const me = (over: Partial<MeResponse["profile"]> = {}, handle: Partial<MeResponse["handle"]> = {}): MeResponse => ({
  status: "active",
  phoneLast4: "0123",
  profile: {
    firstName: "Ananya",
    gender: "woman",
    groupPref: "open",
    photo: { url: "/files/x", expiresAt: "2026-10-26T10:00:00Z" },
    ...over,
  },
  handle: { state: "pending", kind: "instagram", handle: "ananya.k", rejectReason: null, ...handle },
  matchable: { ok: true, missing: [] },
  consent: { noticeVersion: "2026-10-26", current: true },
});

describe("stepFinished", () => {
  it.each([
    ["the first screen of a launch", null, "welcome", null],
    ["the next step", "usage", "sign_in", "usage"],
    ["a member who skips the profile", "sign_in", "location", "sign_in"],
    ["the last question", "location", "done", "location"],
    ["a sign-out from the app", "done", "notice", null],
    ["a sign-out half way", "location", "notice", null],
  ] as const)("%s", (_name, before, now, finished) => {
    expect(stepFinished(before, now)).toBe(finished);
  });
});

describe("profileComplete", () => {
  test("a first name is enough: the guide asks for no gender or photo", () => {
    expect(profileComplete(me())).toBe(true);
    expect(profileComplete(me({ gender: null, photo: null }))).toBe(true);
  });

  test.each([
    ["no name", me({ firstName: null })],
    ["a blank name", me({ firstName: "  " })],
  ])("is false with %s", (_name, value) => {
    expect(profileComplete(value)).toBe(false);
  });

  // The handle step left with go-together, so an account without one, or with one turned down, is not held in onboarding.
  test("the handle does not hold the member in onboarding", () => {
    expect(profileComplete(me({}, { state: "missing", kind: null, handle: null }))).toBe(true);
    expect(profileComplete(me({}, { state: "rejected", rejectReason: "not_found" }))).toBe(true);
  });
});

const NOTICE = "2026-10-26";
const meOf = (over: { consent?: boolean; complete?: boolean } = {}) => {
  const value = me(over.complete === false ? { firstName: null } : {});
  return { ...value, consent: { noticeVersion: NOTICE, current: over.consent ?? true } };
};

const gateInput = (over: Partial<GateInput> & { session: SessionPhase }): GateInput => ({
  welcomeSeen: false,
  acceptedNotice: null,
  noticeVersion: NOTICE,
  usageAnswered: true,
  locationAnswered: true,
  me: { data: undefined, failed: false },
  ...over,
});

describe("resolveGate", () => {
  test("waits while the session is read from the keychain, whatever else is known", () => {
    expect(resolveGate(gateInput({ session: "loading", welcomeSeen: true, acceptedNotice: NOTICE }))).toEqual({ kind: "loading" });
  });

  test("waits while the phone is wiped at sign-out, so the member's failed reload does not show an error", () => {
    const input = gateInput({ session: "signing_out", welcomeSeen: false, acceptedNotice: null, me: { data: undefined, failed: true } });
    expect(resolveGate(input)).toEqual({ kind: "loading" });
  });

  describe("signed out", () => {
    const cases: [boolean, string | null, Gate][] = [
      [false, null, { kind: "ready", step: "welcome" }],
      [false, NOTICE, { kind: "ready", step: "welcome" }],
      [true, null, { kind: "ready", step: "notice" }],
      [true, "2025-01-01", { kind: "ready", step: "notice" }],
      [true, NOTICE, { kind: "ready", step: "sign_in" }],
    ];
    test.each(cases)("welcome seen %s, accepted %s", (welcomeSeen, acceptedNotice, gate) => {
      expect(resolveGate(gateInput({ session: "signed_out", welcomeSeen, acceptedNotice }))).toEqual(gate);
    });

    test("asks about usage data after the notice, and never about location", () => {
      const input = gateInput({ session: "signed_out", welcomeSeen: true, acceptedNotice: NOTICE, usageAnswered: false });
      expect(resolveGate(input)).toEqual({ kind: "ready", step: "usage" });
      expect(resolveGate({ ...input, usageAnswered: true, locationAnswered: false })).toEqual({ kind: "ready", step: "sign_in" });
    });

    test("does not look at the member", () => {
      const input = gateInput({ session: "signed_out", welcomeSeen: true, acceptedNotice: NOTICE, me: { data: meOf(), failed: true } });
      expect(resolveGate(input)).toEqual({ kind: "ready", step: "sign_in" });
    });
  });

  describe("signed in", () => {
    test("waits for the first answer from the cache or the network", () => {
      expect(resolveGate(gateInput({ session: "signed_in" }))).toEqual({ kind: "loading" });
    });

    test("asks for a retry when the first load failed and nothing is cached", () => {
      expect(resolveGate(gateInput({ session: "signed_in", me: { data: undefined, failed: true } }))).toEqual({ kind: "error" });
    });

    test("a cached member passes even when a refresh failed", () => {
      expect(resolveGate(gateInput({ session: "signed_in", me: { data: meOf(), failed: true } }))).toEqual({ kind: "ready", step: "done" });
    });

    const cases: [boolean, boolean, boolean, Gate][] = [];
    for (const welcomeSeen of [false, true])
      for (const consent of [false, true])
        for (const complete of [false, true])
          cases.push([welcomeSeen, consent, complete, { kind: "ready", step: !consent ? "notice" : complete ? "done" : "profile" }]);
    test.each(cases)("welcome seen %s, consent current %s, profile complete %s", (welcomeSeen, consent, complete, gate) => {
      expect(
        resolveGate(gateInput({ session: "signed_in", welcomeSeen, me: { data: meOf({ consent, complete }), failed: false } })),
      ).toEqual(gate);
    });

    test("asks what this phone has no answer to, around the profile", () => {
      const input = gateInput({ session: "signed_in", locationAnswered: false, me: { data: meOf({ complete: false }), failed: false } });
      expect(resolveGate({ ...input, usageAnswered: false })).toEqual({ kind: "ready", step: "usage" });
      expect(resolveGate(input)).toEqual({ kind: "ready", step: "profile" });
      expect(resolveGate({ ...input, me: { data: meOf(), failed: false } })).toEqual({ kind: "ready", step: "location" });
    });

    test("a returning member who has answered both questions here goes straight in", () => {
      const input = gateInput({ session: "signed_in", welcomeSeen: false, acceptedNotice: null, me: { data: meOf(), failed: false } });
      expect(resolveGate(input)).toEqual({ kind: "ready", step: "done" });
    });
  });
});

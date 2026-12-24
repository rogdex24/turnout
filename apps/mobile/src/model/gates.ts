import type { MeResponse } from "@turnout/contract/app/me";

/** The screens a person passes through before the app proper. The notice comes before the phone screen, as the plan asks. */
export const ONBOARDING_STEPS = ["welcome", "notice", "usage", "sign_in", "profile", "location", "done"] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/** The step a person finished when the open one changed, or null: they came from none, or went back because they signed out. */
export function stepFinished(before: OnboardingStep | null, now: OnboardingStep): Exclude<OnboardingStep, "done"> | null {
  if (before === null || before === "done") return null;
  return ONBOARDING_STEPS.indexOf(before) < ONBOARDING_STEPS.indexOf(now) ? before : null;
}

export interface GateFlags {
  signedIn: boolean;
  /** The welcome cards were swiped through or skipped on this phone. */
  welcomeSeen: boolean;
  /** Signed out: this phone stored the current notice version. Signed in: `me.consent.current`. */
  noticeAccepted: boolean;
  /** The person said yes or no to sharing usage data on this phone. */
  usageAnswered: boolean;
  /** Signed in only: the first name is on the account. */
  profileComplete: boolean;
  /** The person said yes or no to using their location on this phone. */
  locationAnswered: boolean;
}

/**
 * Where the router sends a person. Signed out: welcome, then the notice, the usage question and the phone screen. Signed in: the
 * notice again when its version moved, the usage question when it was never answered here, the profile, the location question, then
 * the app. A no is an answer: a question comes once per phone and per person.
 */
export function onboardingStep(flags: GateFlags): OnboardingStep {
  if (!flags.signedIn && !flags.welcomeSeen) return "welcome";
  if (!flags.noticeAccepted) return "notice";
  if (!flags.usageAnswered) return "usage";
  if (!flags.signedIn) return "sign_in";
  if (!flags.profileComplete) return "profile";
  return flags.locationAnswered ? "done" : "location";
}

/** Enough on the account to leave onboarding: a first name. The guide asks for no gender, photo or handle. */
export function profileComplete(me: Pick<MeResponse, "profile">): boolean {
  return !!me.profile.firstName?.trim();
}

export type SessionPhase = "loading" | "signing_out" | "signed_out" | "signed_in";

export interface GateInput {
  session: SessionPhase;
  welcomeSeen: boolean;
  /** The notice version this phone stored before sign-in, or null. */
  acceptedNotice: string | null;
  /** The version the app was built against. */
  noticeVersion: string;
  /** Each question has an answer on this phone, a yes or a no. */
  usageAnswered: boolean;
  locationAnswered: boolean;
  /** The signed-in member's `GET /me`, from the cache or the network. `failed` is a first load that did not get an answer. */
  me: { data: Pick<MeResponse, "profile" | "consent"> | undefined; failed: boolean };
}

/**
 * What the root layout does with the answer: wait (the splash stays up, so no screen flashes), show a retry (signed in, no cached
 * member, no network) or route to a step. A signed-in member with a cached `me` never waits on the network.
 */
export type Gate = { kind: "loading" } | { kind: "error" } | { kind: "ready"; step: OnboardingStep };

export function resolveGate(input: GateInput): Gate {
  // While the phone is wiped at sign-out the member's data is going away, so nothing it says is shown.
  if (input.session === "loading" || input.session === "signing_out") return { kind: "loading" };
  const { welcomeSeen, usageAnswered, locationAnswered } = input;
  if (input.session === "signed_out") {
    const noticeAccepted = input.acceptedNotice === input.noticeVersion;
    const step = onboardingStep({
      signedIn: false,
      welcomeSeen,
      noticeAccepted,
      usageAnswered,
      profileComplete: false,
      locationAnswered,
    });
    return { kind: "ready", step };
  }
  const me = input.me.data;
  if (me === undefined) return input.me.failed ? { kind: "error" } : { kind: "loading" };
  const step = onboardingStep({
    signedIn: true,
    welcomeSeen,
    noticeAccepted: me.consent.current,
    usageAnswered,
    profileComplete: profileComplete(me),
    locationAnswered,
  });
  return { kind: "ready", step };
}

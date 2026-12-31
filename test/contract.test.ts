import { describe, expect, test } from "bun:test";
import {
  canChooseWomenOnly,
  checkTicketFile,
  eventListQuerySchema,
  handleInputSchema,
  MAX_TICKET_BYTES,
  normalizeHandle,
  profilePatchSchema,
  proofKindForSource,
  TICKET_REJECT_REASONS,
  ticketRejectReasonSchema,
} from "@turnout/contract";
import {
  activityListQuerySchema,
  activityToggleRequestSchema,
  clickRequestSchema,
  followsResponseSchema,
  savedEventSchema,
  savedEventsResponseSchema,
} from "@turnout/contract/app/activity";
import {
  otpChallengeResponseSchema,
  otpRequestSchema,
  otpStatusResponseSchema,
  otpVerifyRequestSchema,
  refreshRequestSchema,
  tokenPairSchema,
} from "@turnout/contract/app/auth";
import { compareVersions } from "@turnout/contract/app/config";
import { EXPO_PUSH_TOKEN, registerDeviceRequestSchema } from "@turnout/contract/app/devices";
import { ERROR_CODES, errorBodySchema, errorCodeSchema } from "@turnout/contract/app/errors";
import { checkinRequestSchema, checkinResponseSchema, groupBeforeRevealSchema, groupRevealedSchema } from "@turnout/contract/app/groups";
import { roundCoordinate } from "@turnout/contract/app/location";
import { consentRequestSchema, handleResponseSchema, MAX_PHOTO_BYTES, meResponseSchema } from "@turnout/contract/app/me";
import { NOTICE_PARAGRAPHS, NOTICE_TEXT, NOTICE_VERSION } from "@turnout/contract/app/notice";
import {
  NOTICE_CHANNEL,
  NOTICE_KINDS,
  NOTICE_PUSH_TEXT,
  noticeListQuerySchema,
  noticeReadRequestSchema,
  PUSH_CHANNELS,
  pushGroupKey,
  pushPayloadSchema,
} from "@turnout/contract/app/notices";
import {
  createPlanRequestSchema,
  NO_GROUP_REASONS,
  PLAN_REASONS,
  PLAN_STATES,
  planSchema,
  TERMINAL_PLAN_STATES,
  WITHDRAWN_REASONS,
} from "@turnout/contract/app/plans";
import { instagramShortcode, reelFeedQuerySchema } from "@turnout/contract/app/reels";
import { NEWCOMER_MIN_REVIEWS, NEWCOMER_WELCOMED_PERCENT, newcomerScore } from "@turnout/contract/app/reviews";
import { eventDetailSchema, eventListResponseSchema, eventSchema, newcomerSchema, organiserDetailSchema } from "@turnout/contract/events";
import { inviteFragment, inviteName, readInvite } from "@turnout/contract/inviteLink";
import { withReferral } from "@turnout/contract/referral";
import { FACET_LABEL, findTag, TAG_FACETS, TAGS, tagId } from "@turnout/contract/tags";

describe("women-only rule", () => {
  test("women-only is open to women and non-binary people, not men", () => {
    expect(canChooseWomenOnly("woman")).toBe(true);
    expect(canChooseWomenOnly("non_binary")).toBe(true);
    expect(canChooseWomenOnly("man")).toBe(false);
  });

  test("the profile patch refuses women_only for a man and accepts the rest", () => {
    const patch = (gender: string, groupPref: string) => profilePatchSchema.safeParse({ firstName: "Asha", gender, groupPref });
    expect(patch("man", "women_only").success).toBe(false);
    expect(patch("man", "open").success).toBe(true);
    expect(patch("woman", "women_only").success).toBe(true);
    expect(patch("non_binary", "women_only").success).toBe(true);
    expect(patch("woman", "open").success).toBe(true);
  });

  test("the refusal is reported on groupPref with the women_only code", () => {
    const result = profilePatchSchema.safeParse({ firstName: "Ravi", gender: "man", groupPref: "women_only" });
    expect(result.success).toBe(false);
    const issue = result.error?.issues[0];
    expect(issue?.path).toEqual(["groupPref"]);
    expect(issue?.message).toBe("women_only");
  });

  test("the profile patch needs only a first name; the women-only rule applies when both are sent", () => {
    expect(profilePatchSchema.safeParse({ firstName: "Asha" }).success).toBe(true);
    expect(profilePatchSchema.safeParse({ firstName: "Ravi", groupPref: "women_only" }).success).toBe(true);
    expect(profilePatchSchema.safeParse({ gender: "woman" }).success).toBe(false);
  });

  test("the profile patch trims the name and rejects unknown keys", () => {
    expect(profilePatchSchema.parse({ firstName: "  Asha ", gender: "woman", groupPref: "open" }).firstName).toBe("Asha");
    // A name is one line: a second one would be a line of its own in the message to a host.
    for (const firstName of ["Asha\n2. Ravi", "Asha\r", "Asha\u2028Ravi", "Asha\u2029Ravi", "Asha\u202eRavi", "Asha\tRavi"].map(
      (name) => `${name}.`,
    ))
      expect(profilePatchSchema.safeParse({ firstName }).success).toBe(false);
    // The joiners that Indian scripts need, an accent and a space stay.
    for (const firstName of ["\u0c06\u0c37\u0c4d\u200c\u0c30", "\u0915\u094d\u200d\u0937", "Zo\u00eb", "Asha Rao"])
      expect(profilePatchSchema.safeParse({ firstName }).success).toBe(true);
    expect(profilePatchSchema.safeParse({ firstName: "", gender: "woman", groupPref: "open" }).success).toBe(false);
    expect(profilePatchSchema.safeParse({ firstName: "Asha", gender: "woman", groupPref: "open", lat: 17.4 }).success).toBe(false);
  });
});

describe("normalizeHandle", () => {
  test("instagram: names, @names and profile links all become the bare lower-case name", () => {
    expect(normalizeHandle("instagram", "some.name")).toBe("some.name");
    expect(normalizeHandle("instagram", "  @Some.Name ")).toBe("some.name");
    expect(normalizeHandle("instagram", "instagram.com/some.name/?hl=en")).toBe("some.name");
    expect(normalizeHandle("instagram", "https://www.instagram.com/Some_Name/")).toBe("some_name");
    expect(normalizeHandle("instagram", "https://instagram.com/some.name#top")).toBe("some.name");
  });

  test("instagram: refuses bad shapes", () => {
    expect(normalizeHandle("instagram", "")).toBeNull();
    expect(normalizeHandle("instagram", "a..b")).toBeNull();
    expect(normalizeHandle("instagram", ".ab")).toBeNull();
    expect(normalizeHandle("instagram", "ab.")).toBeNull();
    expect(normalizeHandle("instagram", "has space")).toBeNull();
    expect(normalizeHandle("instagram", "a".repeat(31))).toBeNull();
    expect(normalizeHandle("instagram", "a".repeat(30))).toBe("a".repeat(30));
    expect(normalizeHandle("instagram", "https://www.instagram.com/p/Cxyz123/")).toBeNull();
    expect(normalizeHandle("instagram", "https://www.linkedin.com/in/some-name")).toBeNull();
  });

  test("linkedin: takes the /in/ part from a link or a bare slug", () => {
    expect(normalizeHandle("linkedin", "https://www.linkedin.com/in/Asha-Rao-123/")).toBe("asha-rao-123");
    expect(normalizeHandle("linkedin", "linkedin.com/in/asha-rao?trk=public")).toBe("asha-rao");
    expect(normalizeHandle("linkedin", "https://in.linkedin.com/in/asha-rao/")).toBe("asha-rao");
    expect(normalizeHandle("linkedin", "asha-rao")).toBe("asha-rao");
    expect(normalizeHandle("linkedin", "in/asha-rao")).toBe("asha-rao");
  });

  test("linkedin: 3 to 100 letters, digits and hyphens", () => {
    expect(normalizeHandle("linkedin", "ab")).toBeNull();
    expect(normalizeHandle("linkedin", "abc")).toBe("abc");
    expect(normalizeHandle("linkedin", "a".repeat(101))).toBeNull();
    expect(normalizeHandle("linkedin", "asha_rao")).toBeNull();
    expect(normalizeHandle("linkedin", "https://www.linkedin.com/company/acme")).toBeNull();
  });

  test("the handle schema returns the normalized value and is strict", () => {
    expect(handleInputSchema.parse({ kind: "instagram", handle: "https://instagram.com/Some.Name/" })).toEqual({
      kind: "instagram",
      handle: "some.name",
    });
    expect(handleInputSchema.safeParse({ kind: "instagram", handle: "a..b" }).success).toBe(false);
    expect(handleInputSchema.safeParse({ kind: "twitter", handle: "abc" }).success).toBe(false);
    expect(handleInputSchema.safeParse({ kind: "instagram", handle: "abc", extra: 1 }).success).toBe(false);
  });
});

describe("ticket proof", () => {
  test("BookMyShow takes a screenshot only, other sellers a screenshot or a PDF", () => {
    expect(proofKindForSource("bookmyshow")).toBe("screenshot");
    expect(proofKindForSource("district")).toBe("screenshot_or_pdf");
  });

  test("a PDF for BookMyShow is screenshot_required; for another seller it passes", () => {
    expect(checkTicketFile("screenshot", { mime: "application/pdf", bytes: 1000 })).toEqual({ ok: false, reason: "screenshot_required" });
    expect(checkTicketFile("screenshot_or_pdf", { mime: "application/pdf", bytes: 1000 })).toEqual({ ok: true });
  });

  test("JPEG, PNG and HEIC pass, other types and sizes do not", () => {
    for (const mime of ["image/jpeg", "image/png", "image/heic"]) {
      expect(checkTicketFile("screenshot", { mime, bytes: 1000 })).toEqual({ ok: true });
    }
    expect(checkTicketFile("screenshot", { mime: "image/gif", bytes: 1000 })).toEqual({ ok: false, reason: "unsupported_type" });
    expect(checkTicketFile("screenshot", { mime: "image/png", bytes: MAX_TICKET_BYTES })).toEqual({ ok: true });
    expect(checkTicketFile("screenshot", { mime: "image/png", bytes: MAX_TICKET_BYTES + 1 })).toEqual({ ok: false, reason: "too_large" });
    expect(checkTicketFile("screenshot", { mime: "image/png", bytes: 0 })).toEqual({ ok: false, reason: "empty" });
  });
});

describe("events query", () => {
  test("is strict, so the parked group_eligible is refused", () => {
    expect(eventListQuerySchema.safeParse({ area: "madhapur" }).success).toBe(true);
    expect(eventListQuerySchema.safeParse({ group_eligible: "1" }).success).toBe(false);
  });

  test("takes a search and a place to look around", () => {
    expect(eventListQuerySchema.parse({ q: " jazz " })).toEqual({ q: "jazz" });
    expect(eventListQuerySchema.safeParse({ q: "a".repeat(101) }).success).toBe(false);
    expect(eventListQuerySchema.parse({ lat: "17.4", lng: "78.4", radius_km: "5", sort: "time" })).toMatchObject({
      lat: 17.4,
      radius_km: 5,
    });
    expect(eventListQuerySchema.safeParse({ sort: "price" }).success).toBe(false);
    expect(eventListQuerySchema.safeParse({ lat: "91", lng: "78.4" }).success).toBe(false);
  });

  test("takes a date range, one slug per tag facet and an organiser", () => {
    const query = { from: "2026-12-12", to: "2026-12-13", skill: "beginner", audience: "solo-friendly", organiser: "org-1" };
    expect(eventListQuerySchema.safeParse(query).success).toBe(true);
    expect(eventListQuerySchema.safeParse({ from: "12/12/2026" }).success).toBe(false);
    expect(eventListQuerySchema.safeParse({ skill: "Beginner Friendly" }).success).toBe(false);
    expect(eventListQuerySchema.safeParse({ mood: "chill" }).success).toBe(false);
    expect(eventListQuerySchema.safeParse({ newcomer_friendly: "1" }).success).toBe(true);
    expect(eventListQuerySchema.safeParse({ newcomer_friendly: "yes" }).success).toBe(false);
  });
});

describe("withReferral", () => {
  test("marks a link as ours, wherever its query and fragment are", () => {
    const mark = "utm_source=turnout&utm_medium=referral";
    expect(withReferral("https://a.example/e")).toBe(`https://a.example/e?${mark}`);
    expect(withReferral("https://a.example/e?id=1")).toBe(`https://a.example/e?id=1&${mark}`);
    expect(withReferral("https://a.example/e?")).toBe(`https://a.example/e?${mark}`);
    expect(withReferral("https://a.example/e?id=1#seats")).toBe(`https://a.example/e?id=1&${mark}#seats`);
    expect(withReferral("https://a.example/#/e?x=1")).toBe(`https://a.example/?${mark}#/e?x=1`);
  });

  test("a link that already names a source keeps it", () => {
    for (const link of ["https://a.example/e?utm_source=ig", "https://a.example/e?id=1&UTM_SOURCE=ig"])
      expect(withReferral(link)).toBe(link);
  });
});

describe("location rounding", () => {
  test("a point keeps three decimals, about 110 m", () => {
    expect([roundCoordinate(17.448612), roundCoordinate(-78.39081), roundCoordinate(17)]).toEqual([17.449, -78.391, 17]);
  });
});

describe("newcomer score", () => {
  const rollup = (count: number, welcomed?: number) => ({
    count,
    averageRating: count === 0 ? null : 4,
    newcomerFriendly: { yes: 0, somewhat: 0, no: 0 },
    welcomed,
  });

  test("needs NEWCOMER_MIN_REVIEWS reviews and NEWCOMER_WELCOMED_PERCENT of them welcomed", () => {
    expect(newcomerScore(rollup(NEWCOMER_MIN_REVIEWS - 1, NEWCOMER_MIN_REVIEWS - 1))).toBeNull();
    expect(newcomerScore(rollup(3, 3))).toEqual({ welcomed: 3, count: 3 });
    expect(newcomerScore(rollup(3, 2))).toBeNull();
    expect(newcomerScore(rollup(10, 7))).toEqual({ welcomed: 7, count: 10 });
    expect(newcomerScore(rollup(10, 6))).toBeNull();
    expect(NEWCOMER_WELCOMED_PERCENT).toBe(70);
  });

  test("an older server without the welcomed count shows no score", () => {
    expect(newcomerScore(rollup(10))).toBeNull();
  });
});

describe("tags", () => {
  test("every facet has tags, ids are facet:slug and findTag finds each one", () => {
    for (const facet of TAG_FACETS) {
      expect(TAGS.some((tag) => tag.facet === facet)).toBe(true);
      expect(FACET_LABEL[facet]).toBeTruthy();
    }
    for (const tag of TAGS) expect(findTag(tag.facet, tag.slug)).toBe(tag);
    expect(tagId("skill", "beginner")).toBe("skill:beginner");
    expect(findTag("skill", "nope")).toBeUndefined();
  });
});

describe("event and organiser responses", () => {
  const event = {
    id: "e1",
    url: "https://x/e/e1",
    title: "Board games",
    is_all_day: false,
    starts_at: "2026-12-12T13:00:00.000Z",
    starts_at_local: "2026-12-12T18:30:00+05:30",
    ends_at: null,
    category: "comedy",
    venue: { name: "Cafe", area: "madhapur", lat: null, lng: null },
    is_free: true,
    price_min: null,
    price_max: null,
    currency: "INR",
    source: { name: "luma", url: "https://x" },
    ticket_url: "https://x",
    image_url: null,
    tags: ["activity:board-games", "skill:beginner"],
    organiser: { id: "o1", name: "Board Room" },
  };
  const newcomer = { note: null, skill_level: "beginner", what_to_bring: null, typical_size: "small", languages: ["English"] };

  test("a list item has tags and an organiser; group_eligible may be left out", () => {
    expect(eventSchema.safeParse(event).success).toBe(true);
    expect(eventSchema.safeParse({ ...event, organiser: null, group_eligible: false }).success).toBe(true);
    expect(eventSchema.safeParse({ ...event, tags: undefined }).success).toBe(false);
  });

  test("the detail adds the host's links, the series and the newcomer block", () => {
    const detail = {
      ...event,
      description: null,
      alternate_ticket_urls: [],
      organiser: { id: "o1", slug: "board-room", name: "Board Room", instagram: null, website: null },
      series: { id: "s1", repeats: "Every Saturday" },
      newcomer,
    };
    expect(eventDetailSchema.safeParse(detail).success).toBe(true);
    const newer = { ...detail, newcomer: { ...newcomer, skill_level: "pro" } };
    expect(eventDetailSchema.parse(newer).newcomer).toMatchObject({ skill_level: null, typical_size: "small" });
    expect(eventDetailSchema.safeParse({ ...detail, newcomer: { ...newcomer, skill_level: 1, languages: null } }).success).toBe(false);
  });

  test("an organiser page carries the newcomer block, its series and the rating", () => {
    const rating = { count: 0, averageRating: null, newcomerFriendly: { yes: 0, somewhat: 0, no: 0 } };
    const page = { id: "o1", slug: "board-room", name: "Board Room", url: "https://x/hosts/board-room", instagram: null, website: null };
    expect(organiserDetailSchema.safeParse({ ...page, newcomer, series: [{ id: "s1", repeats: null }], rating }).success).toBe(true);
    expect(organiserDetailSchema.safeParse({ ...page, newcomer, series: [] }).success).toBe(false);
  });
});

describe("app contract: sign-in and sessions", () => {
  test("requests are strict and check their fields", () => {
    expect(otpRequestSchema.safeParse({ phone: "+12025550100", purpose: "sign_in" }).success).toBe(true);
    expect(otpRequestSchema.safeParse({ phone: "+12025550100", purpose: "sign_in", role: "admin" }).success).toBe(false);
    expect(otpRequestSchema.safeParse({ phone: "1", purpose: "sign_in" }).success).toBe(false);
    expect(otpRequestSchema.safeParse({ phone: "+12025550100", purpose: "delete_account" }).success).toBe(false);
    const verify = { challengeId: "abc", phone: "+12025550100", code: "123456", noticeVersion: NOTICE_VERSION };
    expect(otpVerifyRequestSchema.safeParse(verify).success).toBe(true);
    for (const code of ["12345", "1234567", "12345a", " 123456"])
      expect(otpVerifyRequestSchema.safeParse({ ...verify, code }).success).toBe(false);
    expect(otpVerifyRequestSchema.safeParse({ ...verify, extra: 1 }).success).toBe(false);
    expect(refreshRequestSchema.safeParse({ refreshToken: "a".repeat(43) }).success).toBe(true);
    expect(refreshRequestSchema.safeParse({ refreshToken: "short" }).success).toBe(false);
  });

  test("responses parse", () => {
    expect(otpChallengeResponseSchema.safeParse({ challengeId: "x", expiresAt: "2026-10-27T06:10:00.000Z" }).success).toBe(true);
    expect(otpStatusResponseSchema.safeParse({ deliveryStatus: "undeliverable" }).success).toBe(true);
    expect(otpStatusResponseSchema.safeParse({ deliveryStatus: "pending" }).success).toBe(false);
    expect(tokenPairSchema.safeParse({ accessToken: "a", accessExpiresAt: "b", refreshToken: "c", refreshExpiresAt: "d" }).success).toBe(
      true,
    );
    expect(tokenPairSchema.safeParse({ accessToken: "a" }).success).toBe(false);
  });
});

describe("app contract: errors, config and the notice", () => {
  test("every error code is listed once and the body parses", () => {
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
    for (const code of [
      "invalid_request",
      "unauthorized",
      "rate_limited",
      "sign_in_unavailable",
      "otp_cap_reached",
      "women_only",
      "bad_handle",
      "handle_locked",
      "profile_locked",
      "plan_exists",
      "not_matchable",
      "plan_closed",
      "too_late",
      "screenshot_required",
      "bad_ticket",
      "outside_window",
    ]) {
      expect(errorCodeSchema.safeParse(code).success).toBe(true);
    }
    expect(errorBodySchema.safeParse({ error: { code: "Not A Code", message: "x" } }).success).toBe(false);
    expect(errorBodySchema.safeParse({ error: { code: "not_found", message: "nope" } }).success).toBe(true);
    expect(errorBodySchema.safeParse({ error: { code: "plan_exists", message: "x", planId: "01H" } }).success).toBe(true);
    expect(errorBodySchema.safeParse({ error: { code: "not_matchable", message: "x", missing: ["photo", "handle"] } }).success).toBe(true);
    expect(errorBodySchema.safeParse({ error: { code: "not_matchable", message: "x", missing: ["passport"] } }).success).toBe(false);
  });

  test("the notice has a date version, readable text, and none of the banned wording", () => {
    expect(NOTICE_VERSION).toBe("2027-01-01");
    expect(NOTICE_TEXT).toBe(NOTICE_PARAGRAPHS.join("\n\n"));
    for (const word of [/\bverified\b/i, /ID.?check/i, /\bKYC\b/i, /—/]) expect(NOTICE_TEXT).not.toMatch(word);
  });

  test("version comparison goes by number", () => {
    expect(compareVersions("1.2.3", "1.10.0")).toBe(-1);
    expect(compareVersions("2.0.0", "1.99.99")).toBe(1);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
    expect(compareVersions("junk", "0.0.0")).toBe(0);
  });

  test("the /me shape needs every field", () => {
    const me = {
      status: "active",
      phoneLast4: "0100",
      profile: { firstName: null, gender: null, groupPref: "open", photo: null },
      handle: { state: "missing", kind: null, handle: null, rejectReason: null },
      matchable: { ok: false, missing: ["name"] },
      consent: { noticeVersion: null, current: false },
    };
    expect(meResponseSchema.safeParse(me).success).toBe(true);
    expect(meResponseSchema.safeParse({ ...me, status: "banned" }).success).toBe(false);
    expect(meResponseSchema.safeParse({ ...me, matchable: { ok: false, missing: ["selfie"] } }).success).toBe(false);
    expect(consentRequestSchema.safeParse({ noticeVersion: NOTICE_VERSION, extra: 1 }).success).toBe(false);
    expect(handleResponseSchema.safeParse({ state: "approved" }).success).toBe(false);
    expect(MAX_PHOTO_BYTES).toBe(10 * 1024 * 1024);
  });
});

describe("app contract: plans, groups, notices and devices", () => {
  test("a plan request takes the public show id and a group type, and nothing else", () => {
    expect(createPlanRequestSchema.safeParse({ eventId: "show-1", groupType: "open" }).success).toBe(true);
    expect(createPlanRequestSchema.safeParse({ eventId: "show-1", groupType: "women_only" }).success).toBe(true);
    expect(createPlanRequestSchema.safeParse({ eventId: "show-1", groupType: "mixed" }).success).toBe(false);
    expect(createPlanRequestSchema.safeParse({ eventId: "", groupType: "open" }).success).toBe(false);
    for (const extra of [{ lat: 17.4 }, { lng: 78.4 }, { userId: "u1" }]) {
      expect(createPlanRequestSchema.safeParse({ eventId: "show-1", groupType: "open", ...extra }).success).toBe(false);
    }
  });

  test("plan states and reasons are listed once, and every terminal state is a state", () => {
    expect(new Set(PLAN_STATES).size).toBe(PLAN_STATES.length);
    expect(new Set(PLAN_REASONS).size).toBe(PLAN_REASONS.length);
    for (const state of TERMINAL_PLAN_STATES) expect(PLAN_STATES).toContain(state);
    expect(NO_GROUP_REASONS).toContain("group_called_off");
    expect(WITHDRAWN_REASONS).toContain("deleted");
  });

  test("the plan shape has no member id, handle or location", () => {
    const plan = {
      id: "01hplan",
      eventId: "show-1",
      state: "finding_group",
      reason: null,
      groupType: "open",
      show: { title: "A show", startsAt: "2026-11-20T14:00:00.000Z", venueName: "A hall" },
      ticket: { state: "approved", rejectReason: null },
      joinUntil: "2026-11-19T14:00:00.000Z",
      group: null,
      createdAt: "2026-11-01T00:00:00.000Z",
    };
    expect(planSchema.safeParse(plan).success).toBe(true);
    expect(planSchema.safeParse({ ...plan, state: "matched" }).success).toBe(false);
    expect(Object.keys(planSchema.shape).some((key) => /member|user|handle|lat|lng/i.test(key))).toBe(false);
  });

  test("the group before T-3h has no field that could name a member", () => {
    const before = {
      state: "locked",
      size: 5,
      belowPlan: false,
      revealAt: "2026-11-20T11:00:00.000Z",
      meetAt: "2026-11-20T12:30:00.000Z",
      showSnapshot: { title: "A show", startsAt: "2026-11-20T14:00:00.000Z", venueName: "A hall" },
    };
    expect(groupBeforeRevealSchema.safeParse(before).success).toBe(true);
    expect(Object.keys(groupBeforeRevealSchema.shape).sort()).toEqual(["belowPlan", "meetAt", "revealAt", "showSnapshot", "size", "state"]);
    const revealed = {
      ...before,
      state: "live",
      cafe: { name: "A cafe", address: null, lat: null, lng: null, isFallback: true },
      members: [{ memberRef: "ref1", firstName: "Asha", photoUrl: null, checkedIn: false, isYou: true }],
    };
    expect(groupRevealedSchema.safeParse(revealed).success).toBe(true);
    expect(Object.keys(groupRevealedSchema.shape.members.element.shape).sort()).toEqual([
      "checkedIn",
      "firstName",
      "isYou",
      "memberRef",
      "photoUrl",
    ]);
    expect(checkinResponseSchema.safeParse({ checkedIn: true }).success).toBe(true);
    expect(checkinResponseSchema.safeParse({ checkedIn: false }).success).toBe(false);
    expect(checkinRequestSchema.safeParse({}).success).toBe(true);
    expect(checkinRequestSchema.safeParse({ lat: 12.9, lng: 77.6 }).success).toBe(false);
  });

  test("every notice kind has a push line, and no line holds a name, a place or a banned word", () => {
    expect(Object.keys(NOTICE_PUSH_TEXT).sort()).toEqual([...NOTICE_KINDS].sort());
    for (const { title, body } of Object.values(NOTICE_PUSH_TEXT)) {
      expect(`${title} ${body}`).not.toMatch(/\bverified\b|ID.?check|\bKYC\b|—/i);
    }
  });

  test("every notice kind goes to one of the three channels, and only the meet card and head over go to show day", () => {
    expect(Object.keys(NOTICE_CHANNEL).sort()).toEqual([...NOTICE_KINDS].sort());
    for (const channel of Object.values(NOTICE_CHANNEL)) expect(PUSH_CHANNELS).toContain(channel);
    expect(NOTICE_KINDS.filter((kind) => NOTICE_CHANNEL[kind] === "show-day").sort()).toEqual(["head_over", "meet_card_live"]);
    expect(NOTICE_KINDS.filter((kind) => NOTICE_CHANNEL[kind] === "thread")).toEqual(["thread_message"]);
  });

  test("thread pushes share one group key per plan, and no other push has one", () => {
    expect(pushGroupKey("thread_message", "01hp")).toBe("thread:01hp");
    expect(pushGroupKey("thread_message", "01hp")).not.toBe(pushGroupKey("thread_message", "01hq"));
    expect(pushGroupKey("thread_message", null)).toBeNull();
    for (const kind of NOTICE_KINDS.filter((k) => k !== "thread_message")) expect(pushGroupKey(kind, "01hp")).toBeNull();
  });

  test("a push payload is the kind and two ids", () => {
    expect(pushPayloadSchema.safeParse({ kind: "head_over", noticeId: "01hn", planId: "01hp" }).success).toBe(true);
    expect(pushPayloadSchema.safeParse({ kind: "head_over", noticeId: "01hn", planId: null }).success).toBe(true);
    expect(pushPayloadSchema.safeParse({ kind: "event_reminder", noticeId: "01hn", planId: null, eventId: "e1" }).success).toBe(true);
    expect(pushPayloadSchema.safeParse({ kind: "head_over", noticeId: "01hn", planId: "01hp", cafe: "x" }).success).toBe(false);
    expect(pushPayloadSchema.safeParse({ kind: "other", noticeId: "01hn", planId: "01hp" }).success).toBe(false);
  });

  test("notice queries and device registration are strict", () => {
    expect(noticeListQuerySchema.safeParse({}).success).toBe(true);
    expect(noticeListQuerySchema.safeParse({ after: "01hn" }).success).toBe(true);
    expect(noticeListQuerySchema.safeParse({ after: "01hn", limit: 5 }).success).toBe(false);
    expect(noticeReadRequestSchema.safeParse({ upTo: "01hn" }).success).toBe(true);
    expect(noticeReadRequestSchema.safeParse({}).success).toBe(false);
    const device = { expoPushToken: "ExponentPushToken[abcdefghijklmnop]", platform: "android" };
    expect(registerDeviceRequestSchema.safeParse(device).success).toBe(true);
    expect(registerDeviceRequestSchema.safeParse({ ...device, platform: "ios" }).success).toBe(true);
    expect(registerDeviceRequestSchema.safeParse({ ...device, platform: "web" }).success).toBe(false);
    expect(registerDeviceRequestSchema.safeParse({ ...device, expoPushToken: "not-a-token" }).success).toBe(false);
    expect(registerDeviceRequestSchema.safeParse({ ...device, lat: 1 }).success).toBe(false);
  });
});

describe("ticket reject reasons and push tokens", () => {
  test("the reject reasons are a fixed list with no free text", () => {
    expect([...TICKET_REJECT_REASONS]).toEqual(["unreadable", "wrong_show", "wrong_date", "not_a_ticket", "duplicate"]);
    expect(ticketRejectReasonSchema.safeParse("wrong_show").success).toBe(true);
    expect(ticketRejectReasonSchema.safeParse("looks fake").success).toBe(false);
  });

  test("an Expo push token has the bracket shape", () => {
    expect(EXPO_PUSH_TOKEN.test("ExponentPushToken[abcdefghijklmnop]")).toBe(true);
    expect(EXPO_PUSH_TOKEN.test("ExpoPushToken[abcdefghijklmnop]")).toBe(true);
    expect(EXPO_PUSH_TOKEN.test("abcdefghijklmnop")).toBe(false);
  });
});

describe("app contract: reels", () => {
  test("takes the shortcode from reel and post links and refuses anything else", () => {
    expect(instagramShortcode("https://www.instagram.com/reel/DKtoudRzedf/")).toBe("DKtoudRzedf");
    expect(instagramShortcode("https://instagram.com/somevenue/reel/C_ScmAcPM99/?igsh=abc")).toBe("C_ScmAcPM99");
    expect(instagramShortcode("https://www.instagram.com/p/DCle2G_Nwt7")).toBe("DCle2G_Nwt7");
    expect(instagramShortcode("http://www.instagram.com/reel/DKtoudRzedf/")).toBeNull();
    expect(instagramShortcode("https://evil.example/instagram.com/reel/DKtoudRzedf/")).toBeNull();
    expect(instagramShortcode("https://www.instagram.com/somevenue/")).toBeNull();
  });

  test("the feed query is strict", () => {
    expect(reelFeedQuerySchema.safeParse({ after: "01abc" }).success).toBe(true);
    expect(reelFeedQuerySchema.safeParse({ limit: "5" }).success).toBe(false);
  });
});

describe("app contract: saves, follows and clicks", () => {
  test("requests are strict and a ref code is a short plain token", () => {
    expect(activityToggleRequestSchema.safeParse({}).success).toBe(true);
    expect(activityToggleRequestSchema.safeParse({ saved: true }).success).toBe(false);
    expect(activityListQuerySchema.safeParse({ after: "x" }).success).toBe(false);
    expect(clickRequestSchema.safeParse({}).success).toBe(true);
    expect(clickRequestSchema.safeParse({ refCode: "ig_reel-01" }).success).toBe(true);
    for (const refCode of ["", "has space", "a/b", "x".repeat(41)]) expect(clickRequestSchema.safeParse({ refCode }).success).toBe(false);
    expect(clickRequestSchema.safeParse({ memberId: "m" }).success).toBe(false);
  });

  test("responses let the server add a field", () => {
    expect(
      followsResponseSchema.safeParse({ follows: [{ kind: "series", id: "s", name: "Saturday games", followedAt: "t", extra: 1 }] })
        .success,
    ).toBe(true);
    expect(followsResponseSchema.safeParse({ follows: [{ kind: "venue", id: "s", name: "x", followedAt: "t" }] }).success).toBe(false);
    expect(followsResponseSchema.safeParse({ follows: [{ kind: "series", id: "s", followedAt: "t" }] }).success).toBe(false);
    expect(savedEventsResponseSchema.safeParse({ saves: [], next: null }).success).toBe(true);
  });
});

test("the newcomer block parses without food, drinks and finding the host, and with an answer this app does not know", () => {
  const old = { note: null, skill_level: null, what_to_bring: null, typical_size: null, languages: [] };
  expect(newcomerSchema.parse(old)).toEqual(old);
  const newer = {
    ...old,
    skill_level: "expert",
    typical_size: "huge",
    food: "pure_veg",
    alcohol: "bring_your_own",
    taking_part: "watch_first",
  };
  expect(newcomerSchema.parse(newer)).toEqual({ ...old, food: null, alcohol: null, taking_part: null });
});

test('one event of a category this app does not know is "other", and the list still parses; a request for one is still refused', () => {
  const event = {
    id: "e",
    url: "u",
    title: "t",
    is_all_day: false,
    starts_at: null,
    starts_at_local: "s",
    ends_at: null,
    category: "music",
    venue: { name: "n", area: "a", lat: null, lng: null },
    is_free: true,
    price_min: null,
    price_max: null,
    currency: "INR",
    source: { name: "luma", url: "u" },
    ticket_url: "u",
    image_url: null,
    tags: [],
    organiser: null,
  };
  const list = {
    generated_at: "g",
    timezone: "z",
    city: "c",
    count: 2,
    next_cursor: null,
    events: [event, { ...event, category: "dance" }],
  };
  expect(eventListResponseSchema.parse(list).events.map((one) => one.category)).toEqual(["music", "other"]);
  expect(eventListQuerySchema.safeParse({ category: "dance" }).success).toBe(false);
  const save = { eventId: "e", title: "t", startsAt: "s", isAllDay: false, savedAt: "s" };
  expect(savedEventSchema.parse({ ...save, category: "dance" }).category).toBe("other");
  expect(savedEventSchema.parse(save)).toEqual(save);
});

describe("the names on an invite", () => {
  const TELUGU = "\u0c36\u0c4d\u200c\u0c30\u0c40\u0c28\u0c41"; // with a joiner
  const URDU = "\u0632\u06cc\u0646\u0628";
  const taken = ["Priya", "D'Souza", "D\u2019Souza", "Anna-Maria", TELUGU, URDU, "a".repeat(24)];
  const refused = [
    "",
    " ",
    "Pr1ya",
    "\u0c67\u0c68", // Telugu digits
    "paytm.com",
    "a/b",
    "a@b",
    "<b>",
    "Priya \u{1f600}",
    "\u202eayirP",
    "Pri\u202eya",
    "'Priya",
    "\u0301a",
    "\u200dPriya",
    "a".repeat(25),
  ];

  test("takes letters of any script and refuses everything else", () => {
    for (const name of taken) expect([name, inviteName(name)]).toEqual([name, name]);
    for (const name of refused) expect([name, inviteName(name)]).toEqual([name, null]);
    expect(inviteName("  Anna   Maria ")).toBe("Anna Maria");
    expect(inviteName("Jose\u0301")).toBe("Jos\u00e9");
  });

  // What the page prints: the source alone, with nothing of this file in reach.
  const printed = new Function("hash", `return (${readInvite.toString()})(hash, ${inviteName.toString()})`) as (hash: string) => unknown;

  test("comes back out of the link as it went in, in the printed script too", () => {
    for (const to of taken)
      for (const from of [null, "Arun", TELUGU]) {
        const hash = inviteFragment(to, from);
        expect(hash).toMatch(/^#to=[\w%.~-]+(&from=[\w%.~-]+)?$/);
        expect(readInvite(hash, inviteName)).toEqual({ to, from });
        expect(printed(hash)).toEqual({ to, from });
      }
  });

  test("a name we do not take, bad encoding and a missing one are null", () => {
    for (const name of refused) expect(printed(`#to=${encodeURIComponent(name)}&from=Arun`)).toEqual({ to: null, from: "Arun" });
    expect(printed("#to=%E0%A4%A&from=%")).toEqual({ to: null, from: null });
    expect(printed("")).toEqual({ to: null, from: null });
    expect(printed("#from=Arun")).toEqual({ to: null, from: "Arun" });
  });
});

import { NOTICE_KINDS } from "@turnout/contract/app/notices";
import { parsePushData, routeForNotice, UNKNOWN_PUSH_ROUTE } from "./notificationRoute";

describe("parsePushData", () => {
  it("takes the three fields of the payload", () => {
    expect(parsePushData({ kind: "meet_card_live", noticeId: "n1", planId: "p1" })).toEqual({
      kind: "meet_card_live",
      noticeId: "n1",
      planId: "p1",
    });
    expect(parsePushData({ kind: "no_group", noticeId: "n1", planId: null })?.planId).toBeNull();
  });

  it("drops fields the push service adds, and never reads a link from the payload", () => {
    const data = { kind: "no_group", noticeId: "n1", planId: null, projectId: "x", url: "https://example.com" };
    expect(parsePushData(data)).toEqual({ kind: "no_group", noticeId: "n1", planId: null });
  });

  it.each([
    ["a kind this build does not know", { kind: "promo", noticeId: "n1", planId: null }],
    ["no notice id", { kind: "no_group", planId: null }],
    ["nothing", undefined],
    ["a string", "meet_card_live"],
  ])("refuses %s", (_name, data) => {
    expect(parsePushData(data)).toBeNull();
  });
});

describe("routeForNotice", () => {
  it.each([
    ["event_reminder", "/event/e1?from=notice"],
    ["new_date_from_followed", "/event/e1?from=notice"],
    ["host_reply", "/event/e1?from=notice"],
    ["event_changed", "/event/e1?from=notice&changed=1"],
    ["event_called_off", "/event/e1?from=notice&changed=1"],
    ["review_request", "/event/e1/review"],
  ] as const)("opens %s at %s", (kind, route) => {
    expect(routeForNotice({ kind, eventId: "e1" })).toBe(route);
  });

  it("opens Home for a guide kind with no event id, or one that is not an id", () => {
    expect(routeForNotice({ kind: "event_reminder", eventId: null })).toBe("/");
    expect(routeForNotice({ kind: "review_request" })).toBe("/");
    expect(routeForNotice({ kind: "host_reply", eventId: "../settings" })).toBe("/");
    expect(routeForNotice({ kind: "host_reply", eventId: "e1?next=/x" })).toBe("/");
  });

  it("opens Home for every go-together kind while those screens are parked", () => {
    const guide = new Set([
      "event_reminder",
      "new_date_from_followed",
      "host_reply",
      "review_request",
      "event_changed",
      "event_called_off",
    ]);
    for (const kind of NOTICE_KINDS.filter((k) => !guide.has(k))) expect(routeForNotice({ kind, eventId: "e1" })).toBe("/");
    expect(UNKNOWN_PUSH_ROUTE).toBe("/");
  });

  it("reads the event id from the payload", () => {
    expect(parsePushData({ kind: "event_reminder", noticeId: "n1", planId: null, eventId: "e1" })?.eventId).toBe("e1");
  });
});

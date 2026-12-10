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
  it("opens Home for every kind while the go-together screens are parked", () => {
    for (const kind of NOTICE_KINDS) expect(routeForNotice(kind)).toBe("/");
    expect(UNKNOWN_PUSH_ROUTE).toBe("/");
  });
});

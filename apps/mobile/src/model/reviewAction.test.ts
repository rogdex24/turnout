import { myReviewFixture } from "@/api/reviewFixtures";
import { reviewAction } from "./reviewAction";

it("offers nothing when signed out, before the start and after the window", () => {
  expect(reviewAction({ reviewWindow: "open" })).toBe("none");
  expect(reviewAction({ attended: false, mine: null })).toBe("none");
  expect(reviewAction({ attended: false, mine: null, reviewWindow: "not_started" })).toBe("none");
  expect(reviewAction({ attended: true, mine: null, reviewWindow: "closed" })).toBe("none");
});

it("asks whether they went once the event has started", () => {
  expect(reviewAction({ attended: false, mine: null, reviewWindow: "not_ended" })).toBe("iWent");
  expect(reviewAction({ attended: false, mine: null, reviewWindow: "open" })).toBe("iWent");
});

it("waits for the end, then offers a review or an edit", () => {
  expect(reviewAction({ attended: true, mine: null, reviewWindow: "not_ended" })).toBe("waitForEnd");
  expect(reviewAction({ attended: true, mine: null, reviewWindow: "open" })).toBe("write");
  expect(reviewAction({ attended: true, mine: myReviewFixture(), reviewWindow: "open" })).toBe("edit");
  expect(reviewAction({ attended: true, mine: myReviewFixture({ state: "hidden" }), reviewWindow: "open" })).toBe("edit");
});

it("offers nothing for a review the operator removed, which the server will not let them edit", () => {
  expect(reviewAction({ attended: true, mine: myReviewFixture({ state: "removed" }), reviewWindow: "open" })).toBe("none");
});

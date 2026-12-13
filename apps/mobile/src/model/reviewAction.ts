import type { EventReviewsResponse } from "@turnout/contract/app/reviews";

/**
 * What the event page offers about reviews. The server decides the window (`reviewWindow`), so the app never copies the time rule.
 * - `none`: signed out, not started, closed, a server too old to send the window, or a review the operator removed.
 * - `iWent`: the event has started and the member has not said they went.
 * - `waitForEnd`: they went, and the event is still on.
 * - `write` / `edit`: the window is open, with or without their review.
 */
export type ReviewAction = "none" | "iWent" | "waitForEnd" | "write" | "edit";

export function reviewAction(reviews: Pick<EventReviewsResponse, "attended" | "mine" | "reviewWindow">): ReviewAction {
  const { attended, mine, reviewWindow } = reviews;
  if (attended === undefined || reviewWindow === undefined || reviewWindow === "not_started" || reviewWindow === "closed") return "none";
  if (!attended) return "iWent";
  if (reviewWindow === "not_ended") return "waitForEnd";
  if (!mine) return "write";
  return mine.state === "removed" ? "none" : "edit";
}

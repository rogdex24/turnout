import type { ReviewRollup } from "@turnout/contract/app/reviews";

const share = (r: ReviewRollup) => Math.round((r.newcomerFriendly.yes / r.count) * 100);
const members = (count: number) => (count === 1 ? "1 member" : `${count} members`);

/** "4.6 out of 5 from 38 members who went. 80% said it was newcomer-friendly." Empty when there are no reviews. */
export function rollupLine(r: ReviewRollup): string {
  if (r.count === 0 || r.averageRating === null) return "";
  return `${r.averageRating.toFixed(1)} out of 5 from ${members(r.count)} who went. ${share(r)}% said it was newcomer-friendly.`;
}

/** The same, short enough to sit after a host or series name: "4.6 out of 5 from 38 members, 80% newcomer-friendly". */
export function shortRollup(r: ReviewRollup | null): string {
  if (r === null || r.count === 0 || r.averageRating === null) return "";
  return `${r.averageRating.toFixed(1)} out of 5 from ${members(r.count)}, ${share(r)}% newcomer-friendly`;
}

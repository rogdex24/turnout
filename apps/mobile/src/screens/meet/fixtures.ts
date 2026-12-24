// Parked: go-together
// Not wired to any route; "Parked: go-together" in AGENTS.md says how it comes back.
import type { GroupBeforeReveal, GroupMember, GroupRevealed } from "@turnout/contract/app/groups";

/** Made-up groups for tests and stories. The show starts at 7:00 PM IST on 7 Nov 2026 and the group meets an hour before. */
export const SHOW_STARTS_AT = "2026-11-07T13:30:00.000Z";
export const MEET_AT = "2026-11-07T12:30:00.000Z";
export const REVEAL_AT = "2026-11-07T10:30:00.000Z";

export function memberFixture(over: Partial<GroupMember> = {}): GroupMember {
  return { memberRef: "m-priya", firstName: "Priya", photoUrl: null, checkedIn: false, isYou: false, ...over };
}

export const MEMBERS: GroupMember[] = [
  memberFixture(),
  memberFixture({ memberRef: "m-sana", firstName: "Sana" }),
  memberFixture({ memberRef: "m-meera", firstName: "Meera" }),
  memberFixture({ memberRef: "m-you", firstName: "Ananya", isYou: true }),
];

export function groupBeforeRevealFixture(over: Partial<GroupBeforeReveal> = {}): GroupBeforeReveal {
  return {
    state: "confirmed",
    size: 4,
    belowPlan: false,
    revealAt: REVEAL_AT,
    meetAt: MEET_AT,
    showSnapshot: { title: "Traffic Jam Tales", startsAt: SHOW_STARTS_AT, venueName: "Shilpa Kala Vedika" },
    ...over,
  };
}

export function groupFixture(over: Partial<GroupRevealed> = {}): GroupRevealed {
  return {
    ...groupBeforeRevealFixture({ state: "live" }),
    cafe: { name: "Cafe Niloufer", address: "Road No 1, Hitec City", lat: 17.4435, lng: 78.3772, isFallback: false },
    members: MEMBERS,
    ...over,
  };
}

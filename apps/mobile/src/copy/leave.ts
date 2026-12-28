import type { LeaveWords } from "@/model/leaveTime";

/** Every user-facing string lives under src/copy. "When will you leave?" on the event page, and the reminder this phone gives. */
const at = ({ time, day }: LeaveWords) => (day ? `on ${day} at ${time}` : `at ${time}`);

/** What a reminder is made of. It shows on a locked phone, so it never says that somebody goes alone. */
export interface LeaveFacts {
  leaves: string;
  starts: string;
  venue: string | null;
}

/** True whenever it is read: Android can give the reminder after the start. */
const said = ({ leaves, starts, venue }: LeaveFacts) => `You said ${leaves}, for the ${starts} start${venue ? ` at ${venue}` : ""}.`;

export const leave = {
  question: "When will you leave?",
  /** The one control a screen reader gets. Its value is the time. */
  control: "Leave at",
  value: ({ time, day }: LeaveWords) => (day ? `${time}, ${day}` : time),
  earlier: "15 minutes earlier",
  later: "15 minutes later",
  action: "Remind me then",
  set: (words: LeaveWords) => `You leave ${at(words)}`,
  change: "Change",
  changeLabel: "Change when you leave",
  remove: "Remove",
  removeLabel: "Remove the time you leave",
  moved: (was: string, now: string) => `The start changed from ${was} to ${now}, so the time you set is gone.`,
  silent: "Notifications are off, so this phone won't remind you.",
  late: "This phone can give the reminder late, sometimes by an hour.",
  calendar: "Add to calendar",
  calendarFailed: "We couldn't open your calendar.",
  reminder: {
    title: (event: string) => `Time to leave for ${event}`,
    bodies: [
      (facts: LeaveFacts) => `${said(facts)} Half an hour there counts too.`,
      (facts: LeaveFacts) => `${said(facts)} Going for a little while is fine.`,
    ],
  },
} as const;

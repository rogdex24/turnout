import { DAY_MS } from "../../utils/time.js";

/** A start as an event has it. A date-only event is stored at IST midnight of its day. When two are the same is in the contract (`eventStart.ts`). */
export interface Start {
  startsAt: string;
  timeKind: "timed" | "date-only";
}

/** Until when someone can still be on their way to this start: the start itself, or the end of the day when only the day is known. */
export const aheadUntil = (start: Start): number => Date.parse(start.startsAt) + (start.timeKind === "date-only" ? DAY_MS : 0);

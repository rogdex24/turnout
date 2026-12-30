/**
 * "List your event": what a host pastes on the website, and what the page shows back. The server checks the form with
 * `hostPostSchema`, so every message here is read by a host.
 */
import { z } from "zod";

export const HOST_POST_PATH = "/list-your-event";

/** Characters. The first is Instagram's own limit for a caption. */
export const HOST_POST_LIMITS = { words: 2200, link: 500, host: 120, find_us: 120, comes_alone: 300 } as const;

export type HostPostField = keyof typeof HOST_POST_LIMITS;

const upTo = (field: HostPostField) =>
  z
    .string()
    .trim()
    .max(HOST_POST_LIMITS[field], `This is too long. Keep it under ${HOST_POST_LIMITS[field].toLocaleString("en-IN")} characters.`);

/** An https address on a named public host, with no user name, password or port in it. String work only: the contract has no URL global. */
const PUBLIC_PAGE = /^https:\/\/(?:[a-z\d-]+\.)+[a-z]{2,}(?:[/?#]\S*)?$/i;

const read = z.strictObject({
  do: z.literal("read"),
  /** Made by the server on the first read. The same code sent twice is one post. */
  code: z.uuid().optional(),
  /** The India day the card was read on, so a send after midnight can tell that "tomorrow" has moved. */
  read_on: z.iso.date().optional(),
  words: upTo("words").min(1, "Paste the words of your post."),
  link: upTo("link").regex(PUBLIC_PAGE, "Paste the whole link, starting with https://"),
  host: upTo("host").min(1, "Write the host's name or Instagram name."),
  find_us: upTo("find_us").default(""),
  comes_alone: upTo("comes_alone").default(""),
  /** A field nobody sees. Only a program fills it in. */
  company_url: z.literal("").default(""),
  runs_it: z.literal("yes").optional(),
});

export const hostPostSchema = z.discriminatedUnion("do", [
  read,
  read.extend({
    do: z.literal("send"),
    code: z.uuid(),
    read_on: z.iso.date(),
    runs_it: z.literal("yes", "Tick this if you run the event, or if the host asked you to send it."),
  }),
]);

/** What was typed, kept as it was. */
export type HostPostValues = Record<HostPostField, string> & { runs_it: boolean };

export interface HostPostRead {
  /** The India day we counted from. */
  readOn: string;
  title: string | null;
  /** `startsAt` is null when we found no time. `needsYear` is a day that is over and has no year in the words, so a later one may be meant. */
  dates: { day: string; startsAt: string | null; isOver: boolean; needsYear: boolean }[];
  place: string | null;
  /** Rupees for one person, and 0 is free. */
  price: number | null;
  /** A day we read is "tomorrow" or a weekday in the words, and not a date. */
  countsFromToday: boolean;
  /** The words are in an Indian script, at least in part. Our reader knows English only. */
  hasIndianScript: boolean;
}

export type HostPostView =
  | {
      page: "form";
      values: HostPostValues;
      code: string | null;
      read: HostPostRead | null;
      errors: Partial<Record<HostPostField | "runs_it", string>>;
      /** Why nothing was read or sent, when no field is to blame. */
      problem: string | null;
      /** A limit is reached, so writing to us is the other way in. */
      isFull: boolean;
    }
  | {
      page: "private";
      code: string;
      state: "waiting" | "approved" | "rejected";
      sent: Record<HostPostField, string>;
      eventIds: string[];
    }
  | { page: "missing" };

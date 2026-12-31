import type { AskLanguage, ShareFacts } from "@/model/shareDrafts";

/**
 * "Ask someone along" as friends in Hyderabad write it, Hindi and Telugu in Latin letters. The question stands alone and the facts follow
 * it with commas, so no title or place can break the grammar. No word is only for a man or only for a woman, of either person. What each
 * word means, and a second line to choose from, are in docs/product/guide.md, Asking someone along.
 */

type DayPart = "morning" | "afternoon" | "evening" | "night";
const dayPart = (hour: number): DayPart => (hour < 12 ? "morning" : hour < 16 ? "afternoon" : hour < 20 ? "evening" : "night");

const HINDI: Record<DayPart, string> = { morning: "subah", afternoon: "dopahar", evening: "shaam", night: "raat" };
const TELUGU: Record<DayPart, string> = { morning: "podduna", afternoon: "madhyahnam", evening: "sayantram", night: "ratri" };

/** The day, the start and the place. `at` says a clock time ("7", "7:30") the way the language does. */
function facts({ day, time, place }: ShareFacts, parts: Record<DayPart, string>, at: (clock: string) => string): string {
  let start: string | null = null;
  if (time) {
    const hour = time.hour % 12 || 12;
    const minutes = String(time.minute).padStart(2, "0");
    // "Sat raat 1 baje" is also the night after Saturday, so the hours after midnight keep AM.
    if (time.hour < 4) start = `${hour}:${minutes} AM`;
    else start = `${parts[dayPart(time.hour)]} ${at(time.minute === 0 ? `${hour}` : `${hour}:${minutes}`)}`;
  }
  return [day, start, place].filter(Boolean).join(", ");
}

/** The title before the facts. One that ends in its own mark ("Ready?") gets no comma after it. */
const named = (title: string) => (/[.?!…]$/.test(title) ? title : `${title},`);

/** The name goes first, and only then the link is called an invite. */
const hello = (to: string | null, question: string) =>
  to === null ? question : `${to}, ${question.charAt(0).toLowerCase()}${question.slice(1)}`;
const link = (to: string | null, url: string) => (to === null ? url : `Invite: ${url}`);

export const askAlong: Record<AskLanguage, { label: string; write: (facts: ShareFacts, to: string | null) => string }> = {
  en: {
    label: "English",
    write: ({ title, when, venue, url }, to) =>
      `${to === null ? "" : `${to}, `}I'm thinking of going to ${title} on ${[when, venue].filter(Boolean).join(", ")}. Want to come? No stress if not.\n${to === null ? "" : "Your invite: "}${url}`,
  },
  hi: {
    label: "Hindi",
    write: (all, to) =>
      `${hello(to, "Saath chalte?")} ${named(all.title)} ${facts(all, HINDI, (clock) => `${clock} baje`)}. Nahi hua toh koi baat nahi.\n${link(to, all.url)}`,
  },
  te: {
    label: "Telugu",
    write: (all, to) =>
      `${hello(to, "Kalisi veldama?")} ${named(all.title)} ${facts(all, TELUGU, (clock) => (clock.includes(":") ? `${clock} ki` : clock === "1" ? "1 gantaki" : `${clock} gantalaki`))}. Kudarakapothe parledu.\n${link(to, all.url)}`,
  },
};

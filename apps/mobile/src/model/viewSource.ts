import { type AppViewSource, appViewSourceSchema } from "@turnout/contract/app/stats";

/** Where the person came from, from a route's `from`. A page opened by a link from outside carries none, and reads as `link`. */
export function viewSource(from: unknown): AppViewSource {
  const parsed = appViewSourceSchema.safeParse(from);
  return parsed.success ? parsed.data : "link";
}

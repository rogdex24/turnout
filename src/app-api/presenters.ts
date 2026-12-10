import type { FileLink } from "@turnout/contract/app/me";
import { addMinutes } from "../social/dates.js";
import type { AppContext } from "./context.js";

/** A signed link to a stored file, good for the file-link time (5 minutes). */
export function fileLink(app: AppContext, key: string, now: Date): FileLink {
  return { url: app.store.linkFor(key), expiresAt: addMinutes(now, app.config.tunables.fileLinkMinutes).toISOString() };
}

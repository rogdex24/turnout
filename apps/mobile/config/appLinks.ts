import { normalizeLinkHost } from "../src/model/linking.ts";

type Env = Record<string, string | undefined>;

/** The Android intent filter data entry that Expo writes into the manifest. */
export interface IntentFilter {
  action: string;
  autoVerify: boolean;
  data: { scheme: string; host: string; pathPrefix: string }[];
  category: string[];
}

/**
 * `APP_LINKS_HOST` is `go.<host>`. Not set means no app links (the domain does not exist yet), and a value that is not a
 * `go.<domain>` host fails the build, so a typo does not ship a filter for the wrong host.
 */
export function resolveLinkHost(env: Env): string | null {
  const raw = env.APP_LINKS_HOST?.trim();
  if (!raw) return null;
  const host = normalizeLinkHost(raw);
  if (host === null) throw new Error(`APP_LINKS_HOST must be a go.<domain> host name with no scheme or path, got "${raw}"`);
  return host;
}

/**
 * Verified App Links for `https://<host>/e/...`, `/picks/...` and `/places/...`. `autoVerify` makes Android fetch `/.well-known/assetlinks.json` from the host at
 * install. iOS claims the same host through `ios.associatedDomains` in app.config.ts and checks `/.well-known/apple-app-site-association`,
 * which the server serves once `APP_LINKS_IOS_APP_IDS` is set (it needs the Apple developer account's team id, TN3155).
 */
export function androidIntentFilters(host: string | null): IntentFilter[] {
  if (host === null) return [];
  const data = ["/e/", "/picks/", "/places/"].map((pathPrefix) => ({ scheme: "https", host, pathPrefix }));
  return [{ action: "VIEW", autoVerify: true, data, category: ["BROWSABLE", "DEFAULT"] }];
}

/** The apps a host with no booking page is reached in. */
export type HostApp = "whatsapp" | "instagram";

export const HOST_APP_NAMES: Readonly<Record<HostApp, string>> = { whatsapp: "WhatsApp", instagram: "Instagram" };

const HOST_APP_DOMAINS: Readonly<Record<string, HostApp>> = {
  "wa.me": "whatsapp",
  "wa.link": "whatsapp",
  "whatsapp.com": "whatsapp",
  "api.whatsapp.com": "whatsapp",
  "chat.whatsapp.com": "whatsapp",
  "instagram.com": "instagram",
  "ig.me": "instagram",
};

/**
 * The app an event's link opens when the host takes people over WhatsApp or Instagram, or null when the link is a page. Such an event
 * has nothing to book, so the app offers "I'm coming" instead of Book and the server takes the answer.
 *
 * shortcut: a host whose only link is some other page (Facebook, a blog) still gets Book. Add a column on `event` when one turns up.
 */
export function hostApp(link: string | null | undefined): HostApp | null {
  // String work only: the contract has no URL global. The host ends at a slash, query, hash or port, so `wa.me@evil.example` is no match.
  const domain = /^https?:\/\/(?:www\.|m\.)?([^/?#:]+)/i.exec(link?.trim() ?? "")?.[1]?.toLowerCase();
  return domain !== undefined && Object.hasOwn(HOST_APP_DOMAINS, domain) ? (HOST_APP_DOMAINS[domain] ?? null) : null;
}

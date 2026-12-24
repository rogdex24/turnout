/** The Instagram embed page the app loads for a reel. */
export const reelEmbedUrl = (shortcode: string): string => `https://www.instagram.com/reel/${encodeURIComponent(shortcode)}/embed/`;

/** The reel on Instagram itself. Opened from a button the member presses, never from the embed. */
export const reelInstagramUrl = (shortcode: string): string => `https://www.instagram.com/reel/${encodeURIComponent(shortcode)}/`;

/**
 * Whether `url` is the reel's embed page (with any query or fragment). A literal prefix ending in `/embed/` fixes the origin and the
 * path, and dot segments or backslashes after it are refused, because React Native's `URL` matches by regex and does not
 * normalise them the way the WebView will.
 */
export function isEmbedPage(url: string, shortcode: string): boolean {
  const prefix = reelEmbedUrl(shortcode);
  if (!url.startsWith(prefix)) return false;
  const rest = url.slice(prefix.length);
  return !/\.\.|%2e|\\/i.test(rest);
}

/**
 * Whether the embed may load a request. The top frame loads only the reel's embed page or `about:blank`; a frame inside the page
 * may load https or `about:blank`. Everything else is stopped and nothing is opened outside the app. Android's direct callback
 * leaves `isTopFrame` out, so a missing value counts as the top frame.
 */
export function mayLoadInEmbed(request: { url: string; isTopFrame?: boolean }, shortcode: string): boolean {
  if (request.url === "about:blank") return true;
  if (request.isTopFrame === false) return request.url.startsWith("https://");
  return isEmbedPage(request.url, shortcode);
}

/** What the embed's script tells the app: the video has a frame to show, it is playing, it stopped (a pause, or to load more), or it cannot play. */
export type EmbedMessage = "ready" | "playing" | "stopped" | "error";

const MESSAGES: readonly string[] = ["ready", "playing", "stopped", "error"] satisfies EmbedMessage[];

/** Android's WebView labels a message with the sender's origin only, not its page. */
const INSTAGRAM_ORIGINS: readonly string[] = ["https://www.instagram.com", "https://www.instagram.com/"];

/**
 * Reads a message from the embed. Anything that is not one of the four words, or that comes from another page, is dropped. On
 * Android the label is the origin, so a message from Instagram's own origin counts: the top frame never leaves the reel's page.
 */
export function readEmbedMessage(event: { url: string; data: string }, shortcode: string): EmbedMessage | null {
  const fromEmbed = isEmbedPage(event.url, shortcode) || INSTAGRAM_ORIGINS.includes(event.url);
  if (!fromEmbed || !MESSAGES.includes(event.data)) return null;
  return event.data as EmbedMessage;
}

/**
 * The names on an invite. They travel in the part of the link after the `#`, which a browser never sends, so they reach no server and
 * no log. The page prints the source of `inviteName` and `readInvite` into its script, so neither refers to anything outside itself.
 */

/** The most letters a name on an invite has. */
export const INVITE_NAME_MAX = 24;

/** A first name as an invite shows it, or null for anything else: no digit, dot, slash, emoji or direction mark ever shows. */
export function inviteName(text: string): string | null {
  const name = text.trim().replace(/\s+/g, " ").normalize("NFC");
  // Letters and their marks in any script, a space, an apostrophe, a hyphen, and the two joiners Indian scripts and Urdu are written with.
  return /^\p{L}(?:[\p{L}\p{M} '’-]|\u200c|\u200d){0,23}$/u.test(name) ? name : null;
}

const encode = (name: string): string => encodeURIComponent(name).replace(/'/g, "%27");

/** What goes after the address: `#to=<name>&from=<name>`, for names that passed `inviteName`. */
export function inviteFragment(to: string, from: string | null): string {
  return `#to=${encode(to)}${from === null ? "" : `&from=${encode(from)}`}`;
}

/** The names in a fragment, each null when it is missing, badly encoded or refused by `nameOf`, which is always `inviteName`. */
export function readInvite(hash: string, nameOf: (text: string) => string | null): { to: string | null; from: string | null } {
  const read = (key: string) => {
    const part = hash
      .replace(/^#/, "")
      .split("&")
      .find((pair) => pair.startsWith(`${key}=`));
    try {
      return part ? nameOf(decodeURIComponent(part.slice(key.length + 1))) : null;
    } catch {
      return null;
    }
  };
  return { to: read("to"), from: read("from") };
}

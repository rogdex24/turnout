import { Metadata } from "libphonenumber-js/core";
import { AsYouType, getCountryCallingCode, parsePhoneNumberFromString } from "libphonenumber-js/mobile";
import plans from "libphonenumber-js/mobile/metadata";
import { type Country, countryAliases, countryNames } from "@/copy/countries";
import { digitsOnly } from "@/model/phone";

export type { Country };

/** The phone field: the country beside it, and the number as it is typed, grouped the way that country writes it. */
export interface PhoneDraft {
  country: Country;
  text: string;
}

export const EMPTY_PHONE: PhoneDraft = { country: "IN", text: "" };

/**
 * The test phones and the store reviewer, who signs in to the production build. Every build takes them, with any area code; the server
 * lets in only the ones on its allowlist (`src/social/model/phone.ts`).
 */
const FICTIONAL = /^\+1\d{3}55501\d{2}$/;

export const dialCode = (country: Country): string => getCountryCallingCode(country);

export interface CountryRow {
  iso: Country;
  name: string;
  /** Digits only, such as `91`. */
  dial: string;
  flag: string;
}

const flagOf = (iso: string): string => String.fromCodePoint(...[...iso].map((letter) => 0x1f1a5 + letter.charCodeAt(0)));

export function countryRow(iso: Country): CountryRow {
  return { iso, name: countryNames[iso], dial: dialCode(iso), flag: flagOf(iso) };
}

const COUNTRIES: readonly CountryRow[] = (Object.keys(countryNames) as Country[]).map(countryRow);

/** Where several countries share a code, the one it means until the number says otherwise (US for 1, GB for 44). */
const mainCountry = (dial: string): string | undefined => plans.country_calling_codes[dial]?.[0];

interface MobilePlan {
  pattern: () => string;
  /** Shortest first. */
  possibleLengths: () => number[];
}

/** What a mobile number looks like in this country. The package's types leave `type()` out; its other lengths count landlines too. */
function mobilePlan(country: Country): MobilePlan {
  const metadata = new Metadata(plans);
  metadata.selectNumberingPlan(country);
  return (metadata.numberingPlan as unknown as { type: (type: "MOBILE") => MobilePlan }).type("MOBILE");
}

const mobileLengths = (country: Country): number[] => mobilePlan(country).possibleLengths();

/**
 * Reads the digits as a whole mobile number, or null. Countries that share a code are told apart by the number; when it could be either
 * (the Isle of Man and the UK) the one the person picked stays. An area code the parser would add is refused: more digits are coming.
 */
function mobile(digits: string, country: Country): { country: Country; national: string; e164: string } | null {
  const parsed = parsePhoneNumberFromString(digits, country);
  if (!parsed?.isValid() || parsed.getType() !== "MOBILE" || !parsed.country || !(parsed.country in countryNames)) return null;
  const { number: e164, nationalNumber: national, countryCallingCode } = parsed;
  if (national.length > digits.length) return null;
  const stays = countryCallingCode === dialCode(country) && new RegExp(`^(?:${mobilePlan(country).pattern()})$`).test(national);
  return { country: stays ? country : (parsed.country as Country), national, e164 };
}

function grouped(digits: string, country: Country): PhoneDraft {
  if (digits === "") return { country, text: "" };
  const dial = dialCode(country);
  return {
    country,
    text: new AsYouType()
      .input(`+${dial}${digits}`)
      .slice(dial.length + 1)
      .trim(),
  };
}

/**
 * What the field holds after a keystroke, a paste or an autofill. A number that brings its own country code (`+44 ...`) moves the field to
 * that country as soon as the code is whole and keeps the rest. A leading 0 or a repeated country code goes once the number is whole,
 * and digits past the longest mobile number are not taken.
 */
export function readPhone(raw: string, country: Country): PhoneDraft {
  const digits = digitsOnly(raw);
  if (raw.trim().startsWith("+")) {
    const dial = [1, 2, 3].map((n) => digits.slice(0, n)).find((code) => mainCountry(code) !== undefined);
    if (dial === undefined) return { country, text: `+${digits.slice(0, 15)}` };
    return readPhone(digits.slice(dial.length), dialCode(country) === dial ? country : (mainCountry(dial) as Country));
  }
  const whole = mobile(digits, country);
  if (whole) return grouped(whole.national, whole.country);
  return grouped(digits.slice(0, Math.max(...mobileLengths(country))), country);
}

/**
 * The number as E.164, or null while it is not a whole mobile number. The server does the real check and answers `bad_phone`; this stops
 * the slips before a code is spent. For India the first digit and the length are enough, so a new series works before the app is updated.
 */
export function phoneNumber({ country, text }: PhoneDraft): string | null {
  if (text.startsWith("+")) return null;
  const digits = digitsOnly(text);
  const e164 = `+${dialCode(country)}${digits}`;
  if (FICTIONAL.test(e164) || (country === "IN" && /^[6-9]\d{9}$/.test(digits))) return e164;
  return mobile(digits, country)?.e164 ?? null;
}

/** Why a number that is not whole will not do. */
export function phoneProblem({ country, text }: PhoneDraft): "empty" | "short" | "wrong" {
  const digits = digitsOnly(text);
  if (digits === "") return "empty";
  return digits.length < Math.min(...mobileLengths(country)) ? "short" : "wrong";
}

/** How much of the number is there, 0 to 1. */
export function phoneProgress({ country, text }: PhoneDraft): number {
  return Math.min(1, digitsOnly(text).length / Math.min(...mobileLengths(country)));
}

/** A stored number as it reads on screen: `+91` and two groups of five, `+44 7400 123456`. */
export function phoneLabel(e164: string): string {
  return parsePhoneNumberFromString(e164)?.formatInternational() ?? e164;
}

/** The country this phone is set to, from its language setting. Null when the setting names none. */
export function deviceCountry(locale: string = Intl.DateTimeFormat().resolvedOptions().locale): Country | null {
  const region = /[-_]([A-Z]{2})(?:[-_]|$)/.exec(locale)?.[1];
  return region !== undefined && region in countryNames ? (region as Country) : null;
}

const fold = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/** The list for a search by name, dial code or ISO code: the closest first. With no search, `first` and then everyone else by name. */
export function findCountries(query: string, first: readonly Country[]): CountryRow[] {
  const asked = fold(query);
  if (asked === "") return [...first.map(countryRow), ...COUNTRIES.filter((row) => !first.includes(row.iso))];
  if (/^[+\d\s]+$/.test(asked)) {
    const dial = digitsOnly(asked);
    return COUNTRIES.filter((row) => row.dial.startsWith(dial)).sort((a, b) => Number(isMain(b, dial)) - Number(isMain(a, dial)));
  }
  const rank = ({ iso, name }: CountryRow): number => {
    const also = fold(countryAliases[iso] ?? "").split(" ");
    if (iso.toLowerCase() === asked || also.includes(asked)) return 0;
    if (fold(name).startsWith(asked)) return 1;
    return [...fold(name).split(/[\s(-]+/), ...also].some((word) => word.startsWith(asked)) || fold(name).includes(` ${asked}`) ? 2 : 3;
  };
  return COUNTRIES.filter((row) => rank(row) < 3).sort((a, b) => rank(a) - rank(b));
}

const isMain = (row: CountryRow, dial: string): boolean => row.dial === dial && mainCountry(dial) === row.iso;

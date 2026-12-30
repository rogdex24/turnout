import { expect, test } from "bun:test";
import { cleanTitle, isAdvertisement } from "../src/ingestion/sources/shared.js";
import { indianMobile } from "./appHelpers.js";

test("takes marks that only shout off the ends of a title", () => {
  const cases: Record<string, string> = {
    "##This Sankranti, let your home shine#": "This Sankranti, let your home shine",
    "*** Open Mic ***": "Open Mic",
    "Jazz Night!!!": "Jazz Night!",
    "Ready???": "Ready?",
    "Movie Night | Film Screening ||": "Movie Night | Film Screening",
    "Sunday Market -": "Sunday Market",
    "\u2060Perfume Making Workshop": "Perfume Making Workshop",
    "Acme presents Quiz Night": "Acme Quiz Night",
  };
  expect(Object.fromEntries(Object.keys(cases).map((title) => [title, cleanTitle(title)]))).toEqual(cases);
});

test("leaves a real title as it is", () => {
  for (const title of [
    "C# Meetup",
    "Learn C#",
    "#1 Party in Town",
    "#SelfLove Sunday",
    "Ufff... Yellam Sari Agidum",
    "Wait for it...",
    "Really?!",
    "KATYAYANI & CO.",
    "[Hyderabad] Enterprise AI Meetup (December Edition)",
    "Winter Camp 2026-2027",
    "Exhibition on 14-15-16 December 2026",
    "1008-Day Seva 9 10 2026",
    "\u0BAA\u0BCA\u0B99\u0BCD\u0B95\u0BB2\u0BCD \u0BB5\u0BBF\u0BB4\u0BBE \u2013 2027",
    "!!!",
  ]) {
    expect(cleanTitle(title)).toBe(title);
  }
});

test("a phone number never stays in a title, however it is written", () => {
  const phone = indianMobile();
  const ten = phone.slice(3);
  const written = [
    phone,
    ten,
    `+91 ${ten}`,
    `0${ten}`,
    `+91-${ten.slice(0, 5)} ${ten.slice(5)}`,
    `${ten.slice(0, 3)}-${ten.slice(3, 6)}-${ten.slice(6)}`,
  ];
  for (const number of written) {
    expect(cleanTitle(`Pottery Class \u{1F4DE} ${number}`)).toBe("Pottery Class");
    expect(cleanTitle(`Pottery Class | CALL ${number}`)).toBe("Pottery Class");
    expect(cleanTitle(`Pottery Class, call us on ${number} / ${number}`)).not.toMatch(/\d{3}/);
    expect(cleanTitle(`Pottery ${number} Class`)).toBe("Pottery Class");
  }
  // Nothing that stood around the number is left hanging.
  const around: Record<string, string> = {
    [`Jam (${ten})`]: "Jam",
    [`Jam (call ${ten} / ${ten}) at Dawn`]: "Jam at Dawn",
    [`Jam (tickets ${ten})`]: "Jam (tickets)",
    [`Jam for bookings, WhatsApp ${ten}!!!`]: "Jam for bookings!",
    [`${ten}: Jam`]: "Jam",
    [ten]: "",
    [`\u{1F4DE} ${phone}`]: "",
    [`Call us on ${ten}`]: "",
  };
  expect(Object.fromEntries(Object.keys(around).map((title) => [title, cleanTitle(title)]))).toEqual(around);
  expect(isAdvertisement(`Call ${ten} for a site visit`)).toBe(true);
  // A number alone does not make it an advertisement.
  expect(isAdvertisement(`Pottery Class call ${phone}`)).toBe(false);
});

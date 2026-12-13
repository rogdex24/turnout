import { describe, expect, test } from "bun:test";
import { TERMS_SECTIONS, TERMS_VERSION } from "@turnout/contract/app/terms";
import { openDb } from "../src/utils/openDb.js";
import { siteResponse } from "../src/web/index.js";

const GRIEVANCE = { name: "A. Officer", address: "1 Example Road", email: "grievance@example.com", phone: "+1 202 555 0100" };
const get = (path: string, options?: Parameters<typeof siteResponse>[3]) =>
  siteResponse(openDb(":memory:"), new Request(`http://localhost${path}`), () => new Date(), options);
// The page escapes quotes and angle brackets, so compare against the text as a browser would show it.
const plain = (html: string) => html.replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
const paragraphs = TERMS_SECTIONS.flatMap((section) => section.paragraphs);
const allText = TERMS_SECTIONS.map((section) => [section.heading, ...section.paragraphs].join("\n")).join("\n");

describe("/terms and the terms of use", () => {
  test("the page carries the version, every heading and paragraph, the grievance block and a link to the notice", async () => {
    const response = get("/terms", { grievance: GRIEVANCE });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const shown = plain(await response.text());
    expect(shown).toContain(TERMS_VERSION);
    for (const section of TERMS_SECTIONS) expect(shown).toContain(section.heading);
    for (const paragraph of paragraphs) expect(shown).toContain(paragraph);
    for (const value of Object.values(GRIEVANCE)) expect(shown).toContain(value);
    expect(shown).toContain('href="/privacy"');
  });

  test("without settings the page says the details are not set, and only the one path answers", async () => {
    expect(await get("/terms").text()).toContain("Details not set");
    expect(get("/terms/").status).toBe(200);
    expect(get("/terms/extra").status).toBe(404);
  });

  test("/privacy and /delete-account link to the terms", async () => {
    for (const path of ["/privacy", "/delete-account"]) expect(await get(path).text()).toContain('href="/terms"');
  });

  test("the text covers the age, going alone, the review rules, reporting and the law", () => {
    expect(TERMS_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const phrase of [
      "18 and over",
      "We do not run the events, sell tickets or take payment",
      "going alone through Turnout",
      "from 24 hours before it starts",
      "we do not check the people who go to events or the hosts who run them",
      "Community guidelines for reviews",
      "We hide or remove a review",
      "write to the grievance officer",
      "within 24 hours",
      "within 15 days",
      "Consumer Protection Act, 2019",
      "Hyderabad, Telangana",
    ]) {
      expect(allText).toContain(phrase);
    }
  });

  test("the text makes no claim of checks or safety and uses no em dash", () => {
    expect(allText).not.toMatch(/verified|id check|id-checked|kyc|\bsafe(ty)?\b|—/i);
  });

  test("docs/product/terms.md holds the same version, headings and paragraphs", async () => {
    const doc = await Bun.file(new URL("../docs/product/terms.md", import.meta.url)).text();
    expect(doc).toContain(`Version ${TERMS_VERSION}`);
    for (const section of TERMS_SECTIONS) expect(doc).toContain(`## ${section.heading}`);
    for (const paragraph of paragraphs) expect(doc).toContain(paragraph);
    expect(doc).not.toContain("—");
  });
});

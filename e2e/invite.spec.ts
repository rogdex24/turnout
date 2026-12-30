import type { Page } from "@playwright/test";
import { SITE_NAME } from "../src/web/config";
import { expect, test } from "./fixtures";

/** /i/<id>: the names are in the part of the address the browser keeps, and the card shows them. */
const TELUGU = "\u0c36\u0c4d\u0c30\u0c40\u0c28\u0c3f\u0c35\u0c3e\u0c38\u0c4d";
const link = (to: string, from = "Arun") => `/i/e1#to=${encodeURIComponent(to)}&from=${encodeURIComponent(from)}`;
const name = (page: Page) => page.locator("#invite-to");
/** Whether the whole name is inside its box, and the box inside the card. */
const fits = (page: Page) =>
  page.evaluate(() => {
    const box = document.querySelector<HTMLElement>(".invite-name")!;
    const body = document.querySelector<HTMLElement>(".invite-body")!;
    return box.scrollWidth <= box.clientWidth + 1 && body.scrollHeight <= body.clientHeight + 1;
  });

for (const reducedMotion of ["no-preference", "reduce"] as const)
  test.describe(`with motion: ${reducedMotion}`, () => {
    test.use({ contextOptions: { reducedMotion } });

    test("both names show, and nothing the page asks for or keeps has them", async ({ page }) => {
      const sent: string[] = [];
      page.on("request", (r) => sent.push(`${r.url()} ${JSON.stringify(r.headers())} ${r.postData() ?? ""}`));
      await page.goto(link("Priya"));
      await expect(name(page)).toHaveText("Priya");
      await expect(page.getByText("Arun asked you along")).toBeVisible();
      const moves = await page.evaluate(() => document.getAnimations().filter((a) => "animationName" in a).length);
      expect(moves > 0).toBe(reducedMotion === "no-preference");
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
      await page.waitForLoadState("networkidle");
      expect(sent.length).toBeGreaterThan(0);
      expect(sent.filter((request) => request.includes("Priya") || request.includes("Arun"))).toEqual([]);
      const left = await page.evaluate(() => ({
        title: document.title,
        stored: localStorage.length + sessionStorage.length + document.cookie.length,
        inTags: [...document.querySelectorAll("*")].some((e) => [...e.attributes].some((a) => /Priya|Arun/.test(a.value))),
      }));
      expect(left).toEqual({ title: `You're invited: Jazz night · ${SITE_NAME}`, stored: 0, inTags: false });
    });
  });

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
  { width: 1280, height: 800 },
])
  test(`every name is whole at ${viewport.width} px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    for (const to of ["Jo", "Priya", "W".repeat(24), "Anna-Maria D'Souza", TELUGU, "\u0632\u06cc\u0646\u0628"]) {
      await page.goto(link(to));
      await expect(name(page)).toHaveText(to);
      expect([to, await fits(page)]).toEqual([to, true]);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });

test("a name that is not letters is left out, and the card follows a new address", async ({ page }) => {
  await page.goto(link("<b>paytm.com</b>", "+1 555"));
  await expect(name(page)).toHaveText("You");
  await expect(page.getByText("Somebody asked you along")).toBeVisible();
  await page.evaluate(() => {
    location.hash = "#to=Asha";
  });
  await expect(name(page)).toHaveText("Asha");
});

test.describe("with no script", () => {
  test.use({ javaScriptEnabled: false });
  test("the card says You, and the reply and the event are there", async ({ page }) => {
    await page.goto(link("Priya"));
    await expect(name(page)).toHaveText("You");
    await expect(page.getByRole("link", { name: "Say yes on WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=Yes/);
    await expect(page.getByRole("heading", { name: "Jazz night" })).toBeVisible();
  });
});

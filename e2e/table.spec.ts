import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** The table game as people play it: one phone starts, the others open its address, and no page runs a script. */
test.use({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });

const answers = (page: Page) => page.locator(".answers button");
const facts = (page: Page) => page.locator(".hand li").allTextContents();

/** Taps each answer in turn until the word shows. Every other tap must say so and take the focus. Returns the right one. */
async function solve(page: Page): Promise<number> {
  for (let i = 0; i < 4; i++) {
    await answers(page).nth(i).click();
    if (await page.locator(".word").count()) return i;
    const said = page.getByRole("alert");
    await expect(said).toHaveText("Not that one. Read the cards out again.");
    await expect(said).toBeFocused();
  }
  throw new Error("No answer was right");
}

async function play(phones: Page[]): Promise<string[]> {
  for (const next of ["Next: Friday", "Next: Saturday", "Next: the three words"]) {
    const held = (await Promise.all(phones.map(facts))).flat();
    expect(new Set(held).size).toBe(8);
    const right = await solve(phones[0]!);
    const words = [await phones[0]!.locator(".word .invite-name").textContent()];
    for (const phone of phones.slice(1)) {
      await answers(phone).nth(right).click();
      words.push(await phone.locator(".word .invite-name").textContent());
    }
    expect(new Set(words).size).toBe(1);
    for (const phone of phones) await phone.getByRole("link", { name: next }).click();
  }
  const talks = (await Promise.all(phones.map(facts))).flat();
  expect(new Set(talks).size).toBe(4);
  return talks;
}

async function others(contexts: BrowserContext[], address: string): Promise<Page[]> {
  return Promise.all(
    contexts.map(async (context) => {
      const page = await context.newPage();
      await page.goto(address);
      return page;
    }),
  );
}

test("four phones: start, join, a wrong answer, three rounds, four questions", async ({ page, browser }) => {
  await page.goto("/table");
  await page.getByRole("link", { name: "Start a table" }).click();
  await expect(page).toHaveURL(/\/table\/[1-9]\d{3}$/);
  const number = page.url().slice(-4);
  const contexts = await Promise.all([1, 2, 3].map(() => browser.newContext({ javaScriptEnabled: false })));
  const joined = await others(contexts, new URL("/table", page.url()).href);
  for (const phone of joined) {
    await phone.getByLabel("Have a number? Type it").fill(number);
    await phone.getByRole("button", { name: "Go to the table" }).click();
    await expect(phone).toHaveURL(page.url());
  }
  const phones = [page, ...joined];
  for (const [i, phone] of phones.entries()) await phone.getByRole("link", { name: `Card ${i + 1}`, exact: true }).click();
  await play(phones);
  await expect(page.getByRole("link", { name: "Send the game on WhatsApp" })).toHaveAttribute(
    "href",
    /^https:\/\/wa\.me\/\?text=.*%2Ftable$/,
  );
  // The next page has PostHog, which sends the address a person came from.
  await page.getByRole("link", { name: "What's on this weekend" }).click();
  await expect(page).toHaveURL(/\/this-weekend$/);
  expect(await page.evaluate(() => document.referrer)).toBe("");
  await Promise.all(contexts.map((context) => context.close()));
});

test("three phones: one holds two cards to the end", async ({ page, browser }) => {
  await page.goto("/table/9999");
  const contexts = await Promise.all([1, 2].map(() => browser.newContext({ javaScriptEnabled: false })));
  const [one, two] = (await others(contexts, page.url())) as [Page, Page];
  await page.getByRole("link", { name: "Take 3 and 4" }).click();
  await one.getByRole("link", { name: "Card 1", exact: true }).click();
  await two.getByRole("link", { name: "Card 2", exact: true }).click();
  await play([page, one, two]);
  await Promise.all(contexts.map((context) => context.close()));
});

// 244 is a phone of 390 px with the page zoomed to 160%.
for (const width of [244, 320, 390, 1280])
  test(`at ${width} px nothing is cut, and on a phone the question and two answers are on the first screen`, async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ viewport: { width, height: 844 }, baseURL });
    const page = await context.newPage();
    // Words that spill out of a button, and a table's number on two lines.
    const cut = () =>
      [
        ...[...document.querySelectorAll(".button")].filter((el) => el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth),
        ...[...document.querySelectorAll<HTMLElement>(".number")].filter(
          (el) => el.offsetHeight > 2 * Number.parseFloat(getComputedStyle(el).fontSize),
        ),
      ].map((el) => el.textContent);
    await page.goto("/table");
    expect(await page.evaluate(cut)).toEqual([]);
    for (const table of [1000, 4827, 9999])
      for (const path of ["", "/1", "/2?round=2", "/3?round=3", "/4?round=end", "/3+4?round=2", "/1+2?round=end"]) {
        await page.goto(`/table/${table}${path}`);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect(await page.evaluate(cut)).toEqual([]);
        if (width >= 390 && /^\/\d\?round=[23]$|^\/1$/.test(path)) await expect(answers(page).nth(1)).toBeInViewport({ ratio: 1 });
      }
    await context.close();
  });

test("the whole sheet prints on one page, without the site around it", async ({ page }) => {
  await page.goto("/table/4827");
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("listitem")).toHaveCount(3);
  await expect(page.locator(".qr")).toBeVisible();
  for (const hidden of [".site-head", ".foot", ".takes"]) await expect(page.locator(hidden)).toBeHidden();
  const pdf = (await page.pdf({ format: "A4" })).toString("latin1");
  expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
});

for (const reducedMotion of ["no-preference", "reduce"] as const)
  test(`the light crosses the word once, with motion: ${reducedMotion}`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ reducedMotion, baseURL });
    const page = await context.newPage();
    await page.goto("/table/4827/1");
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    await solve(page);
    expect((await page.evaluate(() => document.getAnimations().length)) > 0).toBe(reducedMotion === "no-preference");
    await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
    await expect(page.locator(".word .invite-name")).toBeVisible();
    await context.close();
  });

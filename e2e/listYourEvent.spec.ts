import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The site has no script here, so it must work without one. The admin runs on the real clock, so the day is one far ahead.
test.use({ javaScriptEnabled: false });

const words = (title: string) => `${title}\n📅 Saturday, 17 October 2037\n⏰ 7 PM\n📍 Juniper Room, Road No. 4, Banjara Hills`;
const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const [size, viewport] of [
  ["a desktop", { width: 1280, height: 800 }],
  ["a phone", { width: 390, height: 844 }],
] as const)
  for (const colorScheme of ["light", "dark"] as const)
    test.describe(`on ${size}, ${colorScheme}`, () => {
      test.use({ viewport, colorScheme });

      test("a host pastes a post, reads it, puts it right, sends it, and sees it listed once a person added it", async ({
        page,
        browser,
        adminUrl,
      }) => {
        const title = `The ${colorScheme === "light" ? "Yellow" : "Blue"} Lantern Night by ${viewport.width === 390 ? "Hand" : "Table"}`;
        await page.goto("/");
        await page.getByRole("link", { name: "List your event, free" }).click();
        await page.getByLabel("The words of your post").fill(words(title));
        await page.getByLabel("Link to the post or booking page").fill("https://www.instagram.com/p/Lantern01/");
        await page.getByLabel("Host's name or Instagram name").fill("@paper.lantern");
        await page.getByLabel("How do people find you").fill("The long table by the lamp");
        await page.getByRole("button", { name: "Read my post" }).click();

        const card = page.locator("article.read");
        await expect(card.getByRole("heading", { name: title })).toBeVisible();
        await expect(card).toContainText("We could not find the price. Add it to your words.");
        await expect(page.getByRole("heading", { name: "Here's what we read" })).toBeFocused();
        await expect(page.getByLabel("How do people find you")).toHaveValue("The long table by the lamp");
        expect(await wide(page)).toBe(0);

        await page.getByLabel("The words of your post").fill(`${words(title)}\n₹250 per person`);
        await page.getByRole("button", { name: "Read again" }).last().click();
        await expect(card).toContainText("₹250");
        await expect(card).not.toContainText("We could not find");
        await page.getByLabel("I run this event").check();
        await page.getByRole("button", { name: "Send for review" }).click();
        await expect(page.getByRole("heading", { name: "We've got it" })).toBeVisible();
        expect(new URL(page.url()).pathname).toMatch(/^\/list-your-event\/[0-9a-f-]{36}$/);
        expect(await wide(page)).toBe(0);

        const admin = await browser.newPage({ javaScriptEnabled: true });
        await admin.goto(`${adminUrl}/review-queue`);
        // By its own facts: the card of another test's post names this event as one that may be the same.
        const post = admin.getByRole("listitem").filter({ has: admin.locator("dl dd", { hasText: title }) });
        await expect(post).toContainText("Anyone can send this");
        // The code of the private page is in nothing the operator can copy.
        expect(await admin.content()).not.toContain(page.url().split("/").at(-1));
        await post.getByRole("button", { name: "Check and add" }).click();
        const dialog = admin.getByRole("dialog");
        await expect(dialog.getByLabel("How to find the host at this event")).toHaveValue("The long table by the lamp");
        await dialog.getByRole("button", { name: "Save" }).click();
        await expect(post).toHaveCount(0);
        await admin.close();

        await page.reload();
        await expect(page.getByRole("heading", { name: "Your event is listed" })).toBeVisible();
        await page.getByRole("link", { name: title }).click();
        await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
      });
    });

test("the whole form works from the keyboard, and Enter reads and never sends", async ({ page }) => {
  await page.goto("/list-your-event");
  await page.getByLabel("The words of your post").focus();
  await page.keyboard.insertText(words("The Keyboard Night"));
  await page.keyboard.press("Tab");
  await page.keyboard.type("http://example.com/night");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Paper Lantern");
  await page.keyboard.press("Enter");
  const alert = page.getByRole("alert");
  await expect(alert).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(alert.getByRole("link", { name: /starting with https/ })).toBeFocused();
  await page.keyboard.press("Enter");
  const link = page.getByLabel("Link to the post or booking page");
  await link.focus();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("https://example.com/night");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Here's what we read" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("I run this event")).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Read again" }).first()).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "We've got it" })).toBeVisible();
});

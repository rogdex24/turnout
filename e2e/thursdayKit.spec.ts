import fs from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The admin runs on the real clock and the fixture edition is long over, so the answer is given its picks here.
const pick = (n: number, change: object = {}) => ({
  eventId: `p${n}`,
  title: `Paper Lantern *Night* ${n}`,
  line: "Made-up line: rows of chairs, done in ninety minutes.",
  startsAt: `2037-10-1${n}T13:30:00.000Z`,
  timeKind: "timed",
  venueName: "Juniper Room",
  area: "Banjara Hills",
  price: "Free",
  instagram: null,
  leftOut: null,
  ...change,
});

async function openKit(page: Page, adminUrl: string, change: object = {}) {
  await page.route("**/api/editions", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const [edition] = body.editions;
    const items = [pick(6), pick(7), pick(8, { leftOut: "outside the dates" })];
    body.editions = [{ ...edition, slug: "lanterns", firstDay: "2037-10-16", lastDay: "2037-10-18", over: false, items, ...change }];
    await route.fulfill({ response, json: body });
  });
  await page.goto(`${adminUrl}/picks`);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ready to post" })).toBeVisible();
}

test("the texts are copied and the slides are saved, from the keyboard", async ({ page, adminUrl, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: adminUrl });
  await openKit(page, adminUrl);
  await expect(page.getByText("Paper Lantern *Night* 8 is left out: outside the dates.")).toBeVisible();

  await page.getByRole("button", { name: "Copy for WhatsApp" }).press("Enter");
  await expect(page.getByText("The message is on your clipboard.")).toBeVisible();
  const message = await page.evaluate(() => navigator.clipboard.readText());
  expect(message).toContain("1. *Paper Lantern Night 6*");
  expect(message.endsWith("https://turnout.example.test/picks/lanterns")).toBe(true);

  await expect(page.getByRole("img", { name: /^1 of 2\. Paper Lantern/ })).toBeVisible();
  const names: string[] = [];
  const sizes: number[][] = [];
  page.on("download", async (download) => {
    names.push(download.suggestedFilename());
    const png = fs.readFileSync(await download.path());
    sizes.push([png.readUInt32BE(16), png.readUInt32BE(20)]);
  });
  await page.getByRole("button", { name: "Download slides" }).press("Enter");
  await expect.poll(() => sizes.length).toBe(4);
  expect(names.sort()).toEqual(["lanterns-01.png", "lanterns-02.png", "lanterns-03.png", "lanterns-04.png"]);
  expect(sizes).toEqual(Array(4).fill([1080, 1350]));

  // Nothing is made from words that are not saved.
  await page.getByLabel("Intro (optional)").fill("Not saved");
  await expect(page.getByRole("heading", { name: "Ready to post" })).toHaveCount(0);
});

test("a collection of twelve gives all its fourteen slides, the last one with the address", async ({ page, adminUrl }) => {
  const items = Array.from({ length: 12 }, (_, n) => pick(6, { eventId: `p${n}`, title: `Evening ${n + 1}` }));
  await openKit(page, adminUrl, { kind: "collection", title: "Evenings", items });
  const names: string[] = [];
  page.on("download", (download) => names.push(download.suggestedFilename()));
  await page.getByRole("button", { name: "Download slides" }).click();
  await expect(page.getByText("14 files, numbered in order.")).toBeVisible();
  await expect.poll(() => names.length).toBe(14);
  expect(names.at(-1)).toBe("lanterns-14.png");
});

test("after a save nothing is made from the old words while the new ones have not come", async ({ page, adminUrl }) => {
  await openKit(page, adminUrl);
  await page.route("**/api/editions", (route) => route.fulfill({ status: 500, json: { error: "No answer" } }));
  await page.route("**/api/editions/*", (route) => route.fulfill({ json: {} }));
  await page
    .getByLabel(/^The line/)
    .first()
    .fill("A new line.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("No answer")).toBeVisible();
  await expect(page.getByText("show once this page has loaded what was saved")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ready to post" })).toHaveCount(0);
});

test("a refused clipboard says so and leaves the text to copy by hand", async ({ page, adminUrl }) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("refused"));
  });
  await openKit(page, adminUrl, { state: "draft" });
  await expect(page.getByText("It is not published yet, so the address in the texts does not open.")).toBeVisible();
  await page.getByRole("button", { name: "Copy caption" }).click();
  await expect(page.getByText("The browser refused. Select the text above and copy it.")).toBeVisible();
});

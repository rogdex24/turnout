import type { Page } from "@playwright/test";
import { SITE_NAME } from "../src/web/config";
import { expect, test } from "./fixtures";

/** S7: the listing and event pages are server-rendered React with the shared tokens, and run only the theme toggle's script. */
function watch(page: Page) {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") problems.push(`${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  return problems;
}

for (const path of ["/", "/c/comedy", "/e/e1"]) {
  test(`${path} loads with no console errors, no map bundle and Inter from our own origin`, async ({ page }) => {
    const problems = watch(page);
    const urls: string[] = [];
    page.on("request", (r) => urls.push(new URL(r.url()).pathname));
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"Inter Variable"/);
    expect(await page.evaluate(() => document.fonts.check('16px "Inter Variable"'))).toBe(true);
    expect(urls.filter((u) => /^\/assets\/(map|chunk|maplibre)/.test(u))).toEqual([]);
    expect(await page.evaluate(() => [...document.scripts].filter((s) => s.src).length)).toBe(0);
    expect(problems).toEqual([]);
  });
}

test("the header is the map's: brand, List / Map and a theme button that cycles auto, light, dark", async ({ page }) => {
  await page.goto("/");
  const head = page.locator(".site-head");
  await expect(head.getByRole("link", { name: SITE_NAME })).toBeVisible();
  await expect(head.getByRole("navigation", { name: "View" }).getByRole("link", { name: "List" })).toHaveAttribute("aria-current", "page");
  const toggle = page.locator("#theme-toggle");
  await expect(toggle).toBeVisible();
  const html = page.locator("html");
  await expect(html).not.toHaveAttribute("data-theme", /.*/);
  await toggle.click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await expect(toggle).toHaveAttribute("aria-label", "Theme: Light. Switch theme");
  await toggle.click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).not.toBe("rgb(237, 232, 225)"); // the dark page color, from the same token as the map
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark"); // stored, applied before paint
  await toggle.click();
  await expect(html).not.toHaveAttribute("data-theme", /.*/);
  // Same size and shape as the map's theme button.
  const box = (await toggle.boundingBox())!;
  expect([Math.round(box.width), Math.round(box.height)]).toEqual([36, 36]);
});

test("filters round-trip: listing to map and back keeps category, area and free", async ({ page }) => {
  await page.goto("/");
  await page.locator("summary", { hasText: "Filters" }).click();
  await page.getByLabel("Event type").selectOption("comedy");
  await page.getByLabel("Free only").check();
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/\?(?=.*category=comedy)(?=.*free=true)/); // the plain GET form also sends its empty fields

  await page.getByRole("navigation", { name: "View" }).getByRole("link", { name: "Map" }).click();
  await expect(page).toHaveURL(/\/map\?category=comedy&free=1$/);
  await expect(page.locator(".mk .tile").first()).toBeVisible();
  // The map applied them: Free is on, the Filters pill is marked, and every pin is a comedy venue.
  await expect(page.getByRole("link", { name: "Free", exact: true })).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("button", { name: /^Filters/ })).toContainText("·");
  for (const label of await page.locator(".mk .tile").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")!)))
    expect(label).toContain("Comedy");

  // Change a filter on the map; the List link follows it live.
  await page.getByRole("link", { name: "Free", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "View" }).getByRole("link", { name: "List" })).toHaveAttribute(
    "href",
    "/?category=comedy",
  );
  await page.getByRole("link", { name: "Free", exact: true }).click();
  await page.getByRole("navigation", { name: "View" }).getByRole("link", { name: "List" }).click();
  await expect(page).toHaveURL(/\/\?category=comedy&free=true$/);
  await page.locator("summary", { hasText: "Filters" }).click();
  await expect(page.getByLabel("Event type")).toHaveValue("comedy");
  await expect(page.getByLabel("Free only")).toBeChecked();
});

test.describe("the front page on a phone, with JavaScript off", () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });

  test("opens on events, and filters are set, read and taken off one at a time", async ({ page }) => {
    await page.goto("/");
    const title = (await page.locator(".event h3").first().boundingBox())!;
    expect(title.y + title.height).toBeLessThan(844);
    await expect(page.getByLabel("Event type")).toBeHidden();
    // Filters stands at the end of the row of quick choices, and opens under it.
    const summary = page.locator("summary", { hasText: "Filters" });
    const row = (await page.getByRole("link", { name: "Today", exact: true }).boundingBox())!;
    const before = (await summary.boundingBox())!;
    expect(before.y).toBe(row.y);
    await summary.click();
    expect(await summary.boundingBox()).toEqual(before);

    await page.getByLabel("Event type").selectOption("comedy");
    await page.getByLabel("Free only").check();
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(summary).toHaveText("Filters (2)");
    await expect(page.getByLabel("Event type")).toBeHidden();
    await expect(page.locator(".on .meta")).toHaveText(/^\d+ events?$/);
    await page.getByRole("link", { name: "Remove Free" }).click();
    await expect(page).toHaveURL(/\/\?category=comedy$/);
    await expect(summary).toHaveText("Filters (1)");
    await expect(page.getByRole("link", { name: "Remove Comedy" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Remove Free" })).toHaveCount(0);
  });

  test("Tonight stays Tonight when a filter is applied", async ({ page }) => {
    await page.goto("/tonight");
    await page.locator("summary", { hasText: "Filters" }).click();
    await page.getByLabel("Free only").check();
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/\/tonight\?.*free=true/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tonight in Hyderabad");
    await expect(page.locator('.quick [aria-current="page"]')).toHaveText(["Tonight", "Free"]);
  });

  test("a tap anywhere on a card opens the event", async ({ page }) => {
    await page.goto("/");
    const picture = (await page.locator(".event .picture").first().boundingBox())!;
    await page.mouse.click(picture.x + picture.width / 2, picture.y + picture.height / 2);
    await expect(page).toHaveURL(/\/e\//);
  });

  test("the choice that is on is in sight, and the page does not scroll sideways at 320", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    for (const path of ["/", "/this-weekend", "/free", "/?category=comedy&area=other&free=true&max_price=500&source=communitie"]) {
      await page.goto(path);
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect([path, await overflow()]).toEqual([path, 0]);
      await page.locator("summary", { hasText: "Filters" }).click();
      expect([path, await overflow()]).toEqual([path, 0]);
    }
    await page.goto("/free");
    await expect(page.locator('.quick [aria-current="page"]')).toBeInViewport({ ratio: 1 });
  });
});

test("the event page offers the source, the calendar and the map, and the map opens on that event", async ({ page }) => {
  await page.goto("/e/e1");
  await expect(page.getByRole("heading", { level: 1, name: "Jazz night" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Book on Communitie" })).toHaveAttribute("href", "/go/e1");
  await expect(page.getByRole("link", { name: "Add to calendar" })).toHaveAttribute("href", "/e/e1.ics");
  await page.getByRole("link", { name: "Show on the map" }).click();
  await expect(page).toHaveURL(/\/map\?event=e1$/);
  await expect(page.locator("li.row.open")).toBeVisible();
});

for (const height of [720, 800])
  test(`the way in is in the first screen of a laptop ${height} high, under the picture and a title of two lines`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height });
    await page.goto("/e/e1");
    await page.locator("h1").evaluate((h1) => {
      h1.textContent = "Jazz night with a quintet that plays until late in the old hall";
    });
    expect((await page.locator("h1").boundingBox())!.height).toBeGreaterThan(60);
    await expect(page.locator(".cover img")).toBeInViewport({ ratio: 1 });
    // Lower, and still as wide as the page's column.
    expect((await page.locator(".cover img").boundingBox())!.width).toBe((await page.locator("dl, .facts").first().boundingBox())!.width);
    await expect(page.getByRole("link", { name: "Book on Communitie" })).toBeInViewport({ ratio: 1 });
  });

test.describe("the event page on a phone, with JavaScript off", () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });

  test("the first screen has what decides it and the way in, and the way in stays in reach", async ({ page }) => {
    await page.goto("/e/e1");
    await page.locator("h1").evaluate((h1) => {
      h1.textContent = "Jazz night with a quintet that plays until late";
    });
    const book = page.getByRole("link", { name: "Book on Communitie" });
    const high = (await page.locator("h1").boundingBox())!.height;
    expect(high).toBeGreaterThan(60); // two lines
    for (const part of [page.locator(".cover img"), page.locator("h1"), ...(await page.locator(".essentials > p").all()), book])
      await expect(part).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".essentials")).toContainText(/Sun, 11 Oct.*Near Hall.*₹499/);
    const width = (await book.boundingBox())!.width;
    await page.setViewportSize({ width: 390, height: 500 }); // the fixture's page is short
    await page.mouse.wheel(0, 5000);
    // The same one link, at the foot, over nothing: the page ends that much lower.
    await expect(book).toHaveCount(1);
    await expect(book).toBeInViewport({ ratio: 1 });
    await expect.poll(async () => (await book.boundingBox())!.y).toBeGreaterThan(420);
    expect((await book.boundingBox())!.width).toBe(width);
    const foot = (await page.getByRole("link", { name: /^List your event/ }).boundingBox())!;
    expect(foot.y + foot.height).toBeLessThan((await book.boundingBox())!.y);
  });

  test("with no link, the calendar and the map still share one full line", async ({ page }) => {
    await page.goto("/e/e1");
    await page.locator(".way").evaluate((way) => way.remove());
    const calendar = (await page.getByRole("link", { name: "Add to calendar" }).boundingBox())!;
    const map = (await page.getByRole("link", { name: "Show on the map" }).boundingBox())!;
    expect(map.y).toBe(calendar.y);
    expect([calendar.x, Math.round(map.x + map.width)]).toEqual([16, 374]);
  });

  test("nothing scrolls sideways at 320", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    for (const path of ["/e/e1", "/e/e2", "/e/none"]) {
      await page.goto(path);
      const long = "\u0c38\u0c02\u0c15\u0c4d\u0c30\u0c3e\u0c02\u0c24\u0c3f".repeat(9);
      await page.locator("h1").evaluate((h1, text) => {
        h1.textContent = text;
      }, long);
      expect([path, await page.evaluate(() => document.documentElement.scrollWidth)]).toEqual([path, 320]);
    }
  });
});

test("every control on the listing has a visible focus ring", async ({ page }) => {
  await page.goto("/");
  await page.locator("summary", { hasText: "Filters" }).click();
  await page.locator("h1").click(); // back to the top of the page
  const seen = new Set<string>();
  for (let i = 0; i < 32; i += 1) {
    await page.keyboard.press("Tab");
    const r = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      // A date field's calendar button is a tab stop of the browser's own; the input does not match :focus-visible there.
      if (!el || el === document.body || !el.matches(":focus-visible")) return null;
      const cs = getComputedStyle(el);
      return {
        name: `${el.tagName} ${el.getAttribute("aria-label") ?? el.getAttribute("name") ?? el.textContent?.trim().slice(0, 20)}`,
        style: cs.outlineStyle,
        width: parseFloat(cs.outlineWidth),
      };
    });
    if (!r) continue;
    seen.add(r.name);
    expect(r, `focus ring on ${r.name}`).toMatchObject({ style: "solid", width: 2 });
  }
  for (const name of ["A Today", "A Free", "SUMMARY Filters", "SELECT category", "BUTTON Apply", "A Jazz night"])
    expect(
      [...seen].some((one) => one.startsWith(name)),
      `${name} in ${[...seen].join(", ")}`,
    ).toBe(true);
});

test("listing times are tabular (S8 item 11)", async ({ page }) => {
  await page.goto("/");
  expect(
    await page
      .locator(".card .m-date")
      .first()
      .evaluate((el) => getComputedStyle(el).fontVariantNumeric),
  ).toContain("tabular-nums");
  expect(
    await page
      .locator(".card .meta")
      .first()
      .evaluate((el) => getComputedStyle(el).fontVariantNumeric),
  ).toContain("tabular-nums");
});

/** The colour a category glyph computes to, as rgb channels 0 to 255 (a color-mix may compute as color(srgb ...) with 0 to 1). */
export const glyphRgb = (el: Element): number[] => {
  const css = getComputedStyle(el).color;
  const v = css
    .match(/[\d.]+/g)!
    .slice(0, 3)
    .map(Number);
  return css.startsWith("color(") ? v.map((n) => n * 255) : v;
};

test.describe("event page icons", () => {
  test("the music Category line draws the sprite icon, tinted toward ink in light mode", async ({ page }) => {
    await page.goto("/e/e1"); // Jazz night, music
    const icon = page.locator(".essentials svg.cat-icon use");
    await expect(icon).toHaveAttribute("href", /\/assets\/icons\/categories\.[0-9a-f]+\.svg#music$/);
    const [r, g, b] = await page.locator(".essentials svg.cat-icon").evaluate(glyphRgb);
    // tint-music #4f7cff mixed with ink #181818 at 30%: still blue-led, darker than the tint.
    expect(b!).toBeGreaterThan(r!);
    expect(b!).toBeLessThan(0xff * 0.85);
    expect(g!).toBeLessThan(0x7c);
  });
  test.describe("dark", () => {
    test.use({ colorScheme: "dark" });
    test("the glyph is lifted toward white", async ({ page }) => {
      await page.goto("/e/e1");
      const [r, g, b] = await page.locator(".essentials svg.cat-icon").evaluate(glyphRgb);
      // #4f7cff at 80% with white at 20% is (114, 150, 255).
      expect(Math.abs(r! - 114)).toBeLessThan(3);
      expect(Math.abs(g! - 150)).toBeLessThan(3);
      expect(b!).toBeGreaterThan(250);
    });
  });
});

/** The color a token has on this page, as computed styles print it. */
const token = (page: Page, name: string) =>
  page.evaluate((n) => {
    const probe = document.createElement("i");
    probe.style.color = `var(--${n})`;
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, name);

for (const colorScheme of ["light", "dark"] as const)
  test.describe(`controls, ${colorScheme}`, () => {
    test.use({ colorScheme });

    test("a primary button changes under the mouse", async ({ page }) => {
      await page.goto("/");
      await page.locator("summary", { hasText: "Filters" }).click();
      const apply = page.getByRole("button", { name: "Apply" });
      const rest = await token(page, "primary");
      await expect(apply).toHaveCSS("background-color", rest);
      await apply.hover();
      await expect(apply).not.toHaveCSS("background-color", rest);
    });

    test("a filter field has the edge that reaches 3:1, on the listing and on the map", async ({ page }) => {
      await page.goto("/");
      const edge = await token(page, "tile-edge");
      for (const field of await page.locator('.filters select, .filters input:not([type="checkbox"])').all())
        await expect(field).toHaveCSS("border-top-color", edge);
      await page.goto("/map");
      await page.getByRole("button", { name: /^Filters/ }).click();
      const dialog = page.getByRole("dialog", { name: "Filters" });
      for (const name of ["Type", "Area", "Activity"])
        await expect(dialog.getByRole("combobox", { name })).toHaveCSS("border-top-color", edge);
    });
  });

test("'All events' and 'Details'-style links compute to the signal color", async ({ page }) => {
  await page.goto("/e/e1");
  const [link, signal] = await page.evaluate(() => {
    const probe = document.createElement("i");
    probe.style.color = "var(--signal)";
    document.body.append(probe);
    const p = getComputedStyle(probe).color;
    probe.remove();
    return [getComputedStyle(document.querySelector("a.link")!).color, p];
  });
  expect(link).toBe(signal);
});

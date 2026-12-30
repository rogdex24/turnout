import { expect, test } from "bun:test";
import { resolveVenueId } from "../src/catalog/venue.js";
import { putEvent } from "../src/ingestion/putEvent.js";
import { analyticsFromEnv, analyticsJs, type WebAnalytics } from "../src/web/analytics.js";
import { siteResponse } from "../src/web/index.js";
import { memoryDb } from "./helpers.js";

const AT = "2026-09-08T12:00:00.000Z";
const ON: WebAnalytics = { key: "phc_test", host: "https://us.i.posthog.com" };

/** Runs the inline script as a browser would and returns what it asked PostHog for. */
function run(js: string) {
  const loaded: { src?: string }[] = [];
  const window: { posthog?: { _i: [string, Record<string, unknown>][] } } = {};
  const first = { parentNode: { insertBefore: (script: { src?: string }) => loaded.push(script) } };
  const document = { createElement: () => ({}), getElementsByTagName: () => [first] };
  new Function("window", "document", `with (window) { ${js} }`)(window, document);
  const [key, config] = window.posthog!._i[0]!;
  return { src: loaded[0]?.src, key, config };
}

test("analytics is off without a key, and the host defaults to the US one", () => {
  expect(analyticsFromEnv({})).toBeUndefined();
  expect(analyticsFromEnv({ POSTHOG_WEB_KEY: " ", POSTHOG_WEB_HOST: "https://eu.i.posthog.com" })).toBeUndefined();
  expect(analyticsFromEnv({ POSTHOG_WEB_KEY: "phc_test", POSTHOG_WEB_HOST: "" })).toEqual(ON);
  expect(analyticsFromEnv({ POSTHOG_WEB_KEY: "phc_test", POSTHOG_WEB_HOST: "https://eu.i.posthog.com" })?.host).toBe(
    "https://eu.i.posthog.com",
  );
});

test("every page carries the script with a key, and is otherwise the page it is without one", async () => {
  const db = memoryDb();
  const venueId = resolveVenueId(db, { name: "Phoenix Arena", area: "gachibowli" });
  const startsAt = "2026-09-12T13:30:00.000Z";
  putEvent(db, { id: "e1", title: "Board games", area: "gachibowli", startsAt, venueId, organiser: "Dice Club", at: AT });
  const get = (path: string, analytics?: WebAnalytics) =>
    siteResponse(db, new Request(`http://localhost${path}`), () => new Date(AT), { analytics });
  const script = `<script>${analyticsJs(ON)}</script>`;
  const pages = [
    "/",
    "/today",
    "/in/gachibowli",
    "/v/phoenix-arena",
    "/o/dice-club",
    "/e/e1",
    "/map",
    "/privacy",
    "/terms",
    "/delete-account",
  ];
  for (const path of [...pages, "/v/none", "/o/none", "/e/none", "/none"]) {
    const plain = get(path);
    expect([path, plain.status]).toEqual([path, pages.includes(path) ? 200 : 404]);
    const without = await plain.text();
    const withKey = await get(path, ON).text();
    expect(without.includes("posthog.init")).toBe(false);
    expect(withKey.split(script)).toHaveLength(2);
    expect(withKey.indexOf(script)).toBeLessThan(withKey.indexOf("</head>"));
    expect(withKey.replace(script, "") === without).toBe(true);
  }
  // What is not a page of the site stays as it is.
  for (const path of ["/preview", "/api/events", "/llms.txt", "/sitemap.xml"])
    expect([path, (await get(path, ON).text()) === (await get(path).text())]).toEqual([path, true]);
  db.close();
});

test("an invite has no script, whatever is at its address, because the names on it are in the address", async () => {
  const db = memoryDb();
  const venueId = resolveVenueId(db, { name: "Phoenix Arena", area: "gachibowli" });
  putEvent(db, { id: "e1", title: "Board games", startsAt: "2026-09-12T13:30:00.000Z", venueId, at: AT });
  for (const path of ["/i/e1", "/i/e1/", "/i/none", "/i/e1/more", "/i"]) {
    const answer = siteResponse(db, new Request(`http://localhost${path}`), () => new Date(AT), { analytics: ON });
    expect([path, (await answer.text()).includes("posthog")]).toEqual([path, false]);
  }
  db.close();
});

test("the script stores nothing in the browser and records no session", () => {
  const { src, key, config } = run(analyticsJs(ON));
  expect(src).toBe("https://us-assets.i.posthog.com/static/array.js");
  expect(key).toBe("phc_test");
  expect(config).toMatchObject({
    api_host: "https://us.i.posthog.com",
    cookieless_mode: "always",
    person_profiles: "never",
    autocapture: true,
    capture_pageview: true,
    disable_session_recording: true,
    advanced_disable_feature_flags: true,
  });
});

test("the text of a map search leaves no trace in what PostHog gets", () => {
  const send = run(analyticsJs(ON)).config.before_send as (event: object | null) => object | null;
  const event = {
    event: "$autocapture",
    timestamp: new Date(AT),
    properties: {
      $current_url: "http://localhost/map?category=other&q=my%20secret#top",
      $referrer: "http://localhost/map?q=my+secret",
      $elements_chain: 'a.row:attr__href="/map?q=my%20secret&event=e1"nth-child="1"',
      $elements: [{ attr__href: "/map?area=other&q=my%20secret" }],
    },
  };
  expect(send(event)).toEqual({
    event: "$autocapture",
    timestamp: new Date(AT),
    properties: {
      $current_url: "http://localhost/map?category=other&q=#top",
      $referrer: "http://localhost/map?q=",
      $elements_chain: 'a.row:attr__href="/map?q=&event=e1"nth-child="1"',
      $elements: [{ attr__href: "/map?area=other&q=" }],
    },
  });
  expect(send(null)).toBeNull();
});

test("a map search with a backslash in it, or with its key written %71, leaves no trace either", () => {
  const send = run(analyticsJs(ON)).config.before_send as (event: object | null) => object | null;
  const properties = {
    $current_url: "http://localhost/map?q=my\\secret&event=e1",
    $referrer: "http://localhost/map?area=other&%71=my%20secret#top",
    $elements_chain: 'a.row:attr__href="/map?q=my\\secret\\"nth-child="1";a:attr__href="/map?%71=secret&free=1"',
    // Other keys that end in q, and a sentence, stay.
    $el_text: "faq=1 100%71 ?",
  };
  expect(send({ event: "$autocapture", properties })).toEqual({
    event: "$autocapture",
    properties: {
      $current_url: "http://localhost/map?q=&event=e1",
      $referrer: "http://localhost/map?area=other&%71=#top",
      $elements_chain: 'a.row:attr__href="/map?q="nth-child="1";a:attr__href="/map?%71=&free=1"',
      $el_text: "faq=1 100%71 ?",
    },
  });
});

test("a key or host cannot close the script or leave its string", () => {
  const key = '</script><script>alert(1)//"\\';
  const js = analyticsJs({ key, host: "https://x.test/</script>" });
  expect(js).not.toContain("</script");
  expect(run(js)).toMatchObject({ key, config: { api_host: "https://x.test/</script>" } });
});

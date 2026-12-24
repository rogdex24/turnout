import { memoryKv } from "../api/prefs";
import { posthogOptions, resolvePosthogHost } from "./posthog";

test("sends to PostHog in the United States when the build names no host", () => {
  expect(posthogOptions({ store: memoryKv() }).host).toBe("https://us.i.posthog.com");
});

describe("the filter on every event", () => {
  const filter = posthogOptions({ store: memoryKv() }).before_send as unknown as (event: object) => {
    properties?: Record<string, unknown>;
    $set?: Record<string, unknown>;
  };

  it("drops our own properties that name a place or a person, and leaves PostHog's", () => {
    const out = filter({
      event: "event_viewed",
      properties: { event_id: "e1", lat: 17.4, area: "kondapur", $screen_name: "home", $device_name: "Pixel 9", extra: { phone: "x" } },
    });
    expect(out.properties).toEqual({ event_id: "e1", $screen_name: "home", $device_name: "Pixel 9" });
  });

  it("lets only the area through onto the person", () => {
    const person = { area: "kondapur", first_name: "Asha", $survey_responded: true };
    expect(filter({ event: "$set", properties: { $set: person }, $set: person }).$set).toEqual({
      area: "kondapur",
      $survey_responded: true,
    });
  });

  it("scrubs text at any depth and takes the query off a url", () => {
    const out = filter({
      event: "survey sent",
      properties: { url: "turnout://event/abc?q=trek&lat=17.4", $survey_questions: [{ response: "call +1 555-0142" }] },
    });
    expect(out.properties).toEqual({ url: "turnout://event/abc", $survey_questions: [{ response: "call [phone]" }] });
  });

  it("keeps PostHog's own ids whole, even one whose digits read as a phone number", () => {
    const id = "01a2a535-2122-7853-9364-4c32c112171a";
    expect(filter({ event: "$screen", properties: { $session_id: id } }).properties).toEqual({ $session_id: id });
  });
});

describe("resolvePosthogHost", () => {
  const base = () => "http://10.0.2.2:3917/";

  it("leaves a real host and a missing one as they are, without asking for the API address", () => {
    const never = () => {
      throw new Error("not needed");
    };
    expect(resolvePosthogHost("https://eu.i.posthog.com", never)).toBe("https://eu.i.posthog.com");
    expect(resolvePosthogHost(undefined, never)).toBeUndefined();
    expect(resolvePosthogHost("", never)).toBe("");
  });

  it("puts a path on the API server's address, so the e2e build reaches the sink on each platform", () => {
    expect(resolvePosthogHost("/api/app/v1/__test/posthog", base)).toBe("http://10.0.2.2:3917/api/app/v1/__test/posthog");
    expect(resolvePosthogHost("/api/app/v1/__test/posthog", () => "http://localhost:3917")).toBe(
      "http://localhost:3917/api/app/v1/__test/posthog",
    );
  });
});

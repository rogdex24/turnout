import { screenName } from "./screenName";

test.each([
  [["(app)", "(tabs)"], "home"],
  [["(app)", "(tabs)", "saved"], "saved"],
  [["(app)", "event", "[id]"], "event/[id]"],
  [["(app)", "event", "[id]", "review"], "event/[id]/review"],
  [["(onboarding)", "sign-in"], "sign-in"],
  [["+not-found"], "+not-found"],
  // The router has not settled yet, or this is the onboarding entry, which only redirects.
  [[], null],
  [["(onboarding)"], null],
])("%j is %s", (segments, name) => {
  expect(screenName(segments)).toBe(name);
});

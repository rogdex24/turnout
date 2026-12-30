import { dismissBrowser } from "expo-web-browser";
import { redirectSystemPath } from "./nativeIntent";
import { forgetPendingLink, setAppOpen, takeLinkAfterOnboarding } from "./pendingLink";

// The build's config, as `expo-constants` would read it from the manifest.
const mockConfig: { expoConfig: unknown } = { expoConfig: null };
jest.mock("expo-constants", () => ({
  __esModule: true,
  get default() {
    return mockConfig;
  },
}));

function build(extra: Record<string, unknown>, scheme = "turnout") {
  mockConfig.expoConfig = { scheme, extra };
}

afterEach(() => {
  mockConfig.expoConfig = null;
});

describe("redirectSystemPath", () => {
  it("opens a show from the link host, using the build's host and scheme", () => {
    build({ linkHost: "go.example.com" });
    expect(redirectSystemPath({ path: "https://go.example.com/e/abc123", initial: true })).toBe("/event/abc123");
    expect(redirectSystemPath({ path: "turnout://show/abc123", initial: false })).toBe("/event/abc123");
  });

  it("closes a booking page left over the app, and lives with there being none", () => {
    build({ linkHost: "go.example.com" });
    const dismiss = jest.mocked(dismissBrowser).mockClear().mockRejectedValueOnce(new Error("no browser is open"));
    redirectSystemPath({ path: "turnout://show/abc123", initial: true });
    expect(dismiss).not.toHaveBeenCalled();
    expect(redirectSystemPath({ path: "turnout://show/abc123", initial: false })).toBe("/event/abc123");
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it("sends a link to another host, another scheme or another path Home", () => {
    build({ linkHost: "go.example.com" });
    expect(redirectSystemPath({ path: "https://evil.example.com/e/abc123", initial: true })).toBe("/");
    expect(redirectSystemPath({ path: "turnout-dev://show/abc123", initial: true })).toBe("/");
    expect(redirectSystemPath({ path: "https://go.example.com/settings", initial: false })).toBe("/");
  });

  it("accepts no https link in a build with no link host", () => {
    build({});
    expect(redirectSystemPath({ path: "https://go.example.com/e/abc123", initial: true })).toBe("/");
    expect(redirectSystemPath({ path: "turnout://show/abc123", initial: true })).toBe("/event/abc123");
  });

  it("opens the show for an old go link", () => {
    build({ linkHost: "go.example.com" });
    expect(redirectSystemPath({ path: "https://go.example.com/e/abc123/go", initial: true })).toBe("/event/abc123");
  });
});

describe("a show link opened before the app is open", () => {
  // The tests above resolve show links too, which hold them; each test here starts with none held.
  beforeEach(() => {
    forgetPendingLink();
    setAppOpen(false);
  });

  it("is held once for after onboarding, and nothing else is", () => {
    build({ linkHost: "go.example.com" });
    redirectSystemPath({ path: "turnout://settings", initial: true });
    expect(takeLinkAfterOnboarding()).toBeNull();
    redirectSystemPath({ path: "https://go.example.com/e/abc123", initial: true });
    expect(takeLinkAfterOnboarding()).toBe("/event/abc123");
    expect(takeLinkAfterOnboarding()).toBeNull();
  });

  it("is held for a place too", () => {
    build({});
    redirectSystemPath({ path: "turnout://places/seed-lake-path", initial: true });
    expect(takeLinkAfterOnboarding()).toBe("/places/seed-lake-path");
  });

  it("is held for the picks too", () => {
    build({});
    redirectSystemPath({ path: "turnout://picks/weekend-2026-10-30", initial: true });
    expect(takeLinkAfterOnboarding()).toBe("/picks/weekend-2026-10-30");
  });

  it("is not held while the app is open: the router opens it directly", () => {
    build({});
    setAppOpen(true);
    redirectSystemPath({ path: "turnout://show/abc123", initial: false });
    expect(takeLinkAfterOnboarding()).toBeNull();
  });
});

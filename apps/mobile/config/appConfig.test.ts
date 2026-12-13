import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ExpoConfig } from "expo/config";
import appConfig from "../app.config";
import { DATA_EXTRACTION_RULES, RULES_RESOURCE, withNoDataExtraction } from "./noDataExtraction";
import type { Variant } from "./variants";

const API = "https://api.turnout.example";

/** The Expo config for one variant, with only the env that variant needs. */
function configFor(variant: Variant): ExpoConfig {
  const saved = { ...process.env };
  try {
    for (const name of [
      "APP_VARIANT",
      "EXPO_PUBLIC_API_URL",
      "GOOGLE_MAPS_ANDROID_API_KEY",
      "EXPO_PUBLIC_ALLOW_CAPTURE",
      "EXPO_PUBLIC_STORYBOOK",
    ]) {
      delete process.env[name];
    }
    process.env.APP_VARIANT = variant;
    process.env.EXPO_PUBLIC_API_URL = API;
    process.env.GOOGLE_MAPS_ANDROID_API_KEY = "test-key";
    return appConfig({ config: {} as ExpoConfig, projectRoot: "", staticConfigPath: null, packageJsonPath: null });
  } finally {
    process.env = saved;
  }
}

/** The options of a plugin entry, or undefined when the plugin is not listed. */
function pluginOptions(config: ExpoConfig, name: string): Record<string, unknown> | undefined {
  const entry = (config.plugins ?? []).find((p) => (Array.isArray(p) ? p[0] : p) === name);
  return Array.isArray(entry) ? (entry[1] as Record<string, unknown>) : undefined;
}

const VARIANTS: Variant[] = ["development", "e2e", "preview", "production"];

test("cleartext traffic is allowed in the development and e2e variants only", () => {
  for (const variant of VARIANTS) {
    const android = pluginOptions(configFor(variant), "expo-build-properties")?.android as { usesCleartextTraffic: boolean };
    expect(android.usesCleartextTraffic).toBe(variant === "development" || variant === "e2e");
  }
});

test("release variants point at an https server and no variant overrides the iOS transport security default", () => {
  for (const variant of ["preview", "production"] as const) {
    expect((configFor(variant).extra as { apiUrl: { android: string } }).apiUrl.android).toMatch(/^https:\/\//);
  }
  for (const variant of VARIANTS) {
    expect(JSON.stringify(configFor(variant).ios?.infoPlist)).not.toContain("NSAppTransportSecurity");
  }
});

test("Android does not back up the app, in every variant", () => {
  for (const variant of VARIANTS) expect(configFor(variant).android?.allowBackup).toBe(false);
});

test("release builds drop the storage and overlay permissions, and the app asks for no other sensitive one", () => {
  for (const variant of ["preview", "production"] as const) {
    const android = configFor(variant).android;
    expect(android?.blockedPermissions).toEqual(
      expect.arrayContaining([
        "android.permission.READ_EXTERNAL_STORAGE",
        "android.permission.WRITE_EXTERNAL_STORAGE",
        "android.permission.SYSTEM_ALERT_WINDOW",
      ]),
    );
  }
  // expo-screen-capture adds READ_MEDIA_IMAGES for its screenshot listener, which the app does not use. Every variant drops it.
  for (const variant of VARIANTS) {
    expect(configFor(variant).android?.blockedPermissions).toEqual(
      expect.arrayContaining(["android.permission.READ_MEDIA_IMAGES", "android.permission.READ_EXTERNAL_STORAGE"]),
    );
    // Only what the plugins add on top of this is checked in docs/technical/release-gate.md, on the built bundle.
    expect(configFor(variant).android?.permissions).toBeUndefined();
  }
  expect(configFor("development").android?.blockedPermissions).not.toContain("android.permission.SYSTEM_ALERT_WINDOW");
});

test("the permission texts say plainly what the app does with the photo and the location", () => {
  const config = configFor("production");
  const picker = pluginOptions(config, "expo-image-picker");
  expect(picker?.photosPermission).toBe("Turnout uses the photo you choose as your profile picture, so your group can find you.");
  expect(picker?.cameraPermission).toBe(false);
  expect(picker?.microphonePermission).toBe(false);
  const location = pluginOptions(config, "expo-location");
  expect(location?.locationWhenInUsePermission).toContain("how far you are from your group's cafe");
  expect(location?.locationWhenInUsePermission).toContain("Your location stays on your phone.");
  expect(location?.isAndroidBackgroundLocationEnabled).toBe(false);
  expect(location?.isIosBackgroundLocationEnabled).toBe(false);
});

test("Android also excludes everything from a device-to-device transfer, in every variant", async () => {
  for (const variant of VARIANTS) expect(configFor(variant).plugins).toContain(withNoDataExtraction);

  // Run the two mods the plugin registers on a bare manifest and a scratch project folder.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "extraction-"));
  const config = withNoDataExtraction({ name: "t", slug: "t" }) as ExpoConfig & {
    mods: { android: Record<string, (c: object) => Promise<{ modResults: unknown }>> };
  };
  const manifestMod = config.mods.android.manifest;
  const dangerousMod = config.mods.android.dangerous;
  if (!manifestMod || !dangerousMod) throw new Error("The plugin registered no Android mods");
  const manifest = { manifest: { $: {}, application: [{ $: {} }] } };
  const out = (await manifestMod({ modResults: manifest, modRequest: { platform: "android" } })).modResults as typeof manifest;
  expect(out.manifest.application[0]?.$).toEqual({ "android:dataExtractionRules": RULES_RESOURCE });
  await dangerousMod({ modResults: {}, modRequest: { platform: "android", platformProjectRoot: root } });
  const written = fs.readFileSync(path.join(root, "app/src/main/res/xml/data_extraction_rules.xml"), "utf8");
  expect(written).toBe(DATA_EXTRACTION_RULES);
  for (const section of ["cloud-backup", "device-transfer"]) {
    const block = written.split(`<${section}>`)[1]?.split(`</${section}>`)[0] ?? "";
    for (const domain of ["root", "file", "database", "sharedpref", "external"]) expect(block).toContain(`domain="${domain}"`);
  }
});

test("predictive back stays off while react-native-screens 4 sends the gesture past the stack (expo/expo#39092)", () => {
  for (const variant of VARIANTS) expect(configFor(variant).android?.predictiveBackGestureEnabled).toBe(false);
});

test("iOS answers the export question once: the app uses no encryption beyond what Apple exempts", () => {
  for (const variant of VARIANTS) expect(configFor(variant).ios?.infoPlist?.ITSAppUsesNonExemptEncryption).toBe(false);
});

/** The required-reason entries one PrivacyInfo.xcprivacy declares, as "category reason" pairs. */
function declaredReasons(file: string): string[] {
  const xml = fs.readFileSync(file, "utf8").replace(/\s+/g, "");
  const entries = xml.matchAll(
    /<string>(NSPrivacyAccessedAPICategory\w+)<\/string><key>NSPrivacyAccessedAPITypeReasons<\/key><array>(.*?)<\/array>/g,
  );
  return [...entries].flatMap((entry) =>
    [...(entry[2] ?? "").matchAll(/<string>([A-Z0-9.]+)<\/string>/g)].map((r) => `${entry[1]} ${r[1]}`),
  );
}

test("the iOS privacy manifest covers every required-reason API the installed libraries declare", () => {
  const manifest = configFor("production").ios?.privacyManifests;
  expect(manifest?.NSPrivacyTracking).toBe(false);
  const covered = new Set(
    (manifest?.NSPrivacyAccessedAPITypes ?? []).flatMap((t) =>
      t.NSPrivacyAccessedAPITypeReasons.map((reason) => `${t.NSPrivacyAccessedAPIType} ${reason}`),
    ),
  );
  const root = path.resolve(__dirname, "../../../node_modules");
  // The Google Maps bundle is linked only when react-native-maps draws Google maps on iOS; this app uses Apple Maps there.
  const files = fs
    .globSync(["expo-*/ios/**/PrivacyInfo.xcprivacy", "react-native*/**/PrivacyInfo.xcprivacy"], { cwd: root })
    .filter((file) => !file.includes("GoogleMapsPrivacy") && !file.includes("/example/") && !file.includes("/node_modules/"));
  expect(files.length).toBeGreaterThan(5);
  const missing = files.flatMap((file) =>
    declaredReasons(path.join(root, file))
      .filter((pair) => !covered.has(pair))
      .map((pair) => `${file}: ${pair}`),
  );
  expect(missing).toEqual([]);
});

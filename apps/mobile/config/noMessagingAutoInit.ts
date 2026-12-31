import { AndroidConfig, type ConfigPlugin, withAndroidManifest } from "expo/config-plugins";

const { addMetaDataItemToMainApplication, getMainApplicationOrThrow } = AndroidConfig.Manifest;

/**
 * Firebase's messaging SDK registers the phone with Google on the first start, before anyone has read the notice or allowed
 * notifications. This turns that off (https://firebase.google.com/docs/cloud-messaging/android/get-started#prevent-auto-initialization). The app asks
 * for the push address itself after a yes (`src/api/pushNative.ts`), and that call still gets one.
 */
export const withNoMessagingAutoInit: ConfigPlugin = (config) =>
  withAndroidManifest(config, (mod) => {
    addMetaDataItemToMainApplication(getMainApplicationOrThrow(mod.modResults), "firebase_messaging_auto_init_enabled", "false");
    return mod;
  });

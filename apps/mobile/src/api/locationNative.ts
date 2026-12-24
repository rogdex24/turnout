import * as Location from "expo-location";
import { type Fix, type LocationNative, type LocationPermission, USEFUL_ACCURACY_M } from "./location";

function toPermission(response: Location.LocationPermissionResponse): LocationPermission {
  return {
    status: response.granted ? "granted" : response.status === Location.PermissionStatus.DENIED ? "denied" : "undetermined",
    canAskAgain: response.canAskAgain,
  };
}

function toFix({ coords }: Location.LocationObject): Fix {
  return { lat: coords.latitude, lng: coords.longitude, accuracyM: coords.accuracy };
}

/** The phone's location service, foreground only. Jest swaps this module for a fake. */
export const nativeLocation: LocationNative = {
  async permission() {
    return toPermission(await Location.getForegroundPermissionsAsync());
  },
  async requestPermission() {
    return toPermission(await Location.requestForegroundPermissionsAsync());
  },
  enabled: () => Location.hasServicesEnabledAsync(),
  async lastKnown(maxAge) {
    const known = await Location.getLastKnownPositionAsync({ maxAge, requiredAccuracy: USEFUL_ACCURACY_M });
    return known && toFix(known);
  },
  async current() {
    // Android would otherwise put up its own "turn on location accuracy" question, and a read never asks.
    return toFix(await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced, mayShowUserSettingsDialog: false }));
  },
};

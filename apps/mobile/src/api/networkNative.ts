import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from "expo-network";
import type { NetworkSource } from "./queryClient";

// An unknown state is not a reason to hold requests back; only a definite "no network" is.
const connected = (state: NetworkState) => state.isConnected !== false;

/** The device's network from expo-network, fed to the query client's online state. Tests pass their own source. */
export const nativeNetwork: NetworkSource = {
  current: async () => connected(await getNetworkStateAsync()),
  subscribe(listener) {
    const subscription = addNetworkStateListener((state) => listener(connected(state)));
    return () => subscription.remove();
  },
};

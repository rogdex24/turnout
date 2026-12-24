// Per-test setup. Uniwind 1.12 has no Jest support, so className stays a prop on the host element and tests assert on it.

// Screens read the safe-area insets; the library's own mock gives them zero insets without a provider.
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);

// FlashList measures its views on the device. The library's own setup answers with a fixed phone-sized window so the list renders.
require("@shopify/flash-list/jestSetup");

// The phone's notification service does not exist in Jest; screens that mount the app layout get one that does nothing.
jest.mock("@/api/pushNative", () => ({
  nativePush: {
    platform: "other",
    permission: async () => ({ status: "undetermined", canAskAgain: true }),
    requestPermission: async () => ({ status: "denied", canAskAgain: false }),
    expoToken: async () => {
      throw new Error("no push service in Jest");
    },
    setUpChannels: async () => undefined,
    onTap: () => () => undefined,
    setForegroundHandler: () => undefined,
    onTokenChange: () => () => undefined,
  },
}));

// Nor does its location service: this phone was never asked, and has no place to give. A test puts its own answers on the mock.
jest.mock("@/api/locationNative", () => ({
  nativeLocation: {
    permission: jest.fn(async () => ({ status: "undetermined", canAskAgain: true })),
    requestPermission: jest.fn(async () => ({ status: "denied", canAskAgain: false })),
    enabled: jest.fn(async () => true),
    lastKnown: jest.fn(async () => null),
    current: jest.fn(async () => null),
  },
}));

// Nor its random source, which Node has. Loaded here and not per call: a batch of counts can be sent after its test has ended.
jest.mock("expo-crypto", () => {
  const { randomUUID } = require("node:crypto");
  return { randomUUID };
});

// The map is a native view with no Jest build. This stand-in draws the map as a view and each pin as a view named by its title.
jest.mock("react-native-maps", () => {
  const React = require("react");
  const { View } = require("react-native");
  const MapView = ({ children, ...props }: { children?: unknown }) => React.createElement(View, { ...props, testID: "map-view" }, children);
  const Marker = ({ title }: { title?: string }) => React.createElement(View, { testID: "map-pin", accessibilityLabel: title });
  return { __esModule: true, default: MapView, Marker };
});

// Nor can Jest block a screenshot; the after-the-show tests read these calls to see when the screen is protected.
jest.mock("expo-screen-capture", () => ({
  preventScreenCaptureAsync: jest.fn(async () => undefined),
  allowScreenCaptureAsync: jest.fn(async () => undefined),
}));

// Jest has no Liquid Glass: the app takes its solid look, as on Android and before iOS 26. glass.test.tsx switches it on.
jest.mock("expo-glass-effect", () => {
  const { View } = require("react-native");
  return { GlassView: View, isLiquidGlassAvailable: () => false, isGlassEffectAPIAvailable: () => false };
});

// Nor a browser tab: it answers as Android does, as soon as the tab is open.
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn(async () => ({ type: "opened" })), dismissBrowser: jest.fn() }));

// Jest has no web view: the reel embed is a plain view that carries its address, so a test can read which reel is loaded.
jest.mock("react-native-webview", () => {
  const React = require("react");
  const { View } = require("react-native");
  const WebView = React.forwardRef(({ source, testID }: { source: { uri: string }; testID?: string }, ref: unknown) => {
    React.useImperativeHandle(ref, () => ({ injectJavaScript: () => undefined }));
    return React.createElement(View, { testID, accessibilityHint: source.uri });
  });
  return { __esModule: true, WebView, default: WebView };
});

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
    scheduled: async () => [],
    schedule: async () => undefined,
    cancel: async () => undefined,
    expoToken: async () => {
      throw new Error("no push service in Jest");
    },
    setUpChannels: async () => undefined,
    onTap: () => () => undefined,
    setForegroundHandler: () => undefined,
    onTokenChange: () => () => undefined,
  },
}));

// The build names the server; a photo's address is made from it.
process.env.EXPO_PUBLIC_API_URL ??= "http://test.local";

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

// Skia draws on the device. In Jest a canvas is an empty view and a shader or a path is an empty object: tests read what is around it.
jest.mock("@shopify/react-native-skia", () => {
  const React = require("react");
  const { View } = require("react-native");
  const nothing = () => null;
  const path = { addCircle: () => path, build: () => path };
  return {
    Canvas: ({ style, testID }: { style?: object; testID?: string }) => React.createElement(View, { style, testID }),
    ...Object.fromEntries(
      ["Blur", "Circle", "Fill", "Group", "LinearGradient", "Paint", "Path", "Rect", "RoundedRect", "Shader", "Text"].map((name) => [
        name,
        nothing,
      ]),
    ),
    vec: (x: number, y: number) => ({ x, y }),
    useFont: () => null,
    Skia: {
      RuntimeEffect: { Make: () => ({}) },
      Path: { RRect: () => path, MakeFromOp: () => path },
      PathBuilder: { Make: () => path },
      RRectXY: () => ({}),
      XYWHRect: () => ({}),
    },
  };
});

// Reanimated and Gesture Handler run on the device's UI thread. Their own mocks put an animation at its end at once.
// The library's mock is patched, not only the module: expo-router/testing-library puts that mock in place of ours in the router tests.
jest.mock("react-native-reanimated/mock", () => {
  const mock = jest.requireActual("react-native-reanimated/mock");
  // The mock's own interpolateColor answers undefined, and the stage's light reads the color it gets back.
  const interpolateColor = (_at: number, _stops: number[], colors: string[]) => colors[colors.length - 1];
  // Nor does its sensor have the `get` the real one has. This phone lies still.
  const useAnimatedSensor = () => ({ sensor: { get: () => ({ roll: 0, pitch: 0, yaw: 0 }) } });
  return {
    ...mock,
    __esModule: true,
    interpolateColor,
    useAnimatedSensor,
    default: { ...mock.default, createAnimatedComponent: (component: unknown) => component },
  };
});
jest.mock("react-native-reanimated", () => require("react-native-reanimated/mock"));
jest.mock("react-native-worklets", () => ({
  ...require("react-native-worklets/lib/module/mock"),
  scheduleOnRN: (run: (...args: unknown[]) => void, ...args: unknown[]) => run(...args),
}));
require("react-native-gesture-handler/jestSetup");

jest.mock("react-native-keyboard-controller", () => require("react-native-keyboard-controller/jest"));

// A view rendered without a router is in front. Inside one it reads its screen's own focus.
jest.mock("expo-router/build/react-navigation/core/useIsFocused", () => {
  const actual = jest.requireActual("expo-router/build/react-navigation/core/useIsFocused");
  return { ...actual, useIsFocused: () => require("react").use(actual.IsFocusedContext) ?? true };
});

// `waitFor` and `findBy` give up after a second by default, and a screen can take longer than that on a CI machine that runs every
// check at once. A test that passes is no slower for it.
require("@testing-library/react-native").configure({ asyncUtilTimeout: 5_000 });

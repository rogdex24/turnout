import { touchedTestId } from "./touch";

/** Fibers from the touched one up, one per test id (null for a view without one). */
const fibers = (...testIDs: (string | null)[]) =>
  testIDs.reduceRight<object | null>((parent, testID) => ({ memoizedProps: testID === null ? {} : { testID }, return: parent }), null);
const touched = (...testIDs: (string | null)[]) => touchedTestId({ target: { __internalInstanceHandle: fibers(...testIDs) } });

describe("touchedTestId", () => {
  test("finds the nearest test id at or above the touch", () => {
    expect(touched(null, null, "book", "event")).toBe("book");
    expect(touched("save", "event")).toBe("save");
    // Every icon has a test id of its own.
    expect(touched(null, "phosphor-react-native-x-regular", null, "search-clear", "search")).toBe("search-clear");
  });

  test.each([
    ["event-card-01jcz8k3v5q2w4e6r8t0y1u2i3", "event-card"],
    ["reel-save-01ABC", "reel-save"],
    ["day-2026-12-24", "day"],
    ["tab-saved", "tab-saved"],
  ])("cuts the id off %s", (testID, kept) => {
    expect(touched(testID)).toBe(kept);
  });

  test("is null where nothing has a test id, or the event has no element", () => {
    expect(touched(null, "")).toBeNull();
    for (const event of [{}, { target: null }, { target: 42 }]) expect(touchedTestId(event)).toBeNull();
  });
});

// The path to the fiber is private to React Native, so this goes through its own classes: an upgrade that moves it fails here.
test("finds the test id on the event React Native itself makes", () => {
  // Jest's stand-in for View does not register the touch events, so they are taken from the real View's config.
  const registry = require("react-native/Libraries/Renderer/shims/ReactNativeViewConfigRegistry");
  const { default: viewConfig } = require("react-native/Libraries/NativeComponent/PlatformBaseViewConfig");
  Object.assign(registry.customBubblingEventTypes, viewConfig.bubblingEventTypes);
  const { default: ReactNativeElement } = require("react-native/src/private/webapis/dom/nodes/ReactNativeElement");
  const { default: dispatchNativeEvent } = require("react-native/src/private/renderer/events/dispatchNativeEvent");
  const seen: unknown[] = [];
  const handle = {
    ...fibers("event-card-01abc"),
    stateNode: { canonical: { currentProps: { onTouchEndCapture: (event: unknown) => seen.push(touchedTestId(event)) } } },
  };
  dispatchNativeEvent(new ReactNativeElement(1, {}, handle, null), "topTouchEnd", { touches: [], changedTouches: [], timestamp: 1 });
  expect(seen).toEqual(["event-card"]);
});

import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { eventFixture } from "@/api/eventFixtures";
import { EventTile } from "@/screens/home/EventCard";

const mockOpened = jest.fn();
const mockPrefetched = jest.fn();

/** A phone that zooms, set before `ZoomLink` reads the version, and the router's link as a card sees it: its own press after the card's. */
jest.mock("expo-router", () => {
  Object.defineProperty(require("react-native").Platform, "Version", { value: "26.0", configurable: true });
  const { cloneElement } = require("react");
  const Link = ({ href, children }: { href: unknown; children: ReactElement<{ onPress: () => void }> }) =>
    cloneElement(children, {
      onPress: () => {
        children.props.onPress();
        mockOpened(href);
      },
    });
  Link.AppleZoom = ({ children }: { children: ReactElement }) => children;
  return { Link };
});
jest.mock("@/providers/AppProviders", () => ({ useDeps: () => ({ api: {}, queryClient: { prefetchQuery: mockPrefetched } }) }));

it("opens the event once, through the link, on a phone that zooms, and reads it from the first touch", async () => {
  const onPress = jest.fn();
  await render(<EventTile event={eventFixture()} onPress={onPress} />);
  const card = screen.getByTestId("event-card-monsoon-theory");
  expect(card.props.accessibilityRole).toBe("button");
  await fireEvent(card, "pressIn", { nativeEvent: {} });
  expect(mockPrefetched).toHaveBeenCalledTimes(1);
  await fireEvent.press(card);
  expect(mockOpened.mock.calls).toEqual([[{ pathname: "/event/[id]", params: { id: "monsoon-theory", from: "home" } }]]);
  expect(onPress).not.toHaveBeenCalled();
});

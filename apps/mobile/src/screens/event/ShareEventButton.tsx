import type { ApiEvent } from "@turnout/contract/events";
import { springs } from "@turnout/design-tokens";
import { ShareNetwork } from "phosphor-react-native";
import { Share } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from "react-native-reanimated";
import { telemetry } from "@/analytics";
import { appLinkHost } from "@/api/nativeIntent";
import { event as copy } from "@/copy/event";
import { formatEventWhen } from "@/model/eventTime";
import { eventShareUrl } from "@/model/linking";
import { useDeps } from "@/providers/AppProviders";
import { IconButton } from "@/ui/primitives/IconButton";

/** The text the share sheet gets: title, the IST date as the event page writes it, and a link that opens the app where installed. */
export function eventShareMessage(event: ApiEvent, linkHost: string | null): string {
  return copy.shareMessage(event.title, formatEventWhen(event.starts_at_local), eventShareUrl(event.id, linkHost, event.url));
}

/** Share on the poster, beside Back. It lifts off under the finger. The link goes in the message: Android ignores `url`, and iOS shows the message with it. */
export function ShareEventButton({ event }: { event: ApiEvent }) {
  const { prefs } = useDeps();
  const still = useReducedMotion();
  const held = useSharedValue(0);
  const lift = useAnimatedStyle(() => ({
    transform: still ? [] : [{ translateY: -7 * held.get() }, { rotate: `${8 * held.get()}deg` }, { scale: 1 + 0.12 * held.get() }],
  }));
  const share = async () => {
    const result = await Share.share({ message: eventShareMessage(event, appLinkHost()) }).catch(() => null);
    if (result?.action === Share.sharedAction) telemetry(prefs).track("event_shared", { event_id: event.id });
  };
  return (
    <Animated.View style={lift}>
      <IconButton
        icon={ShareNetwork}
        label={copy.share}
        onPress={() => void share()}
        onPressIn={() => held.set(withSpring(1, springs.snappy))}
        onPressOut={() => held.set(withSpring(0, springs.snappy))}
        onPhoto
        testID="share-event"
      />
    </Animated.View>
  );
}

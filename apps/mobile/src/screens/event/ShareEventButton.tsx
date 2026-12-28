import type { ApiEvent } from "@turnout/contract/events";
import { springs } from "@turnout/design-tokens";
import { ShareNetwork } from "phosphor-react-native";
import { useState } from "react";
import { Share } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from "react-native-reanimated";
import { telemetry } from "@/analytics";
import { appLinkHost } from "@/api/nativeIntent";
import { event as copy } from "@/copy/event";
import { formatEventWhen } from "@/model/eventTime";
import { eventShareUrl } from "@/model/linking";
import { type ShareDraft, shareDrafts } from "@/model/shareDrafts";
import { useDeps } from "@/providers/AppProviders";
import { IconButton } from "@/ui/primitives/IconButton";
import { ShareSheet } from "./ShareSheet";

/**
 * Share on the poster, beside Back. It lifts off under the finger and opens the sheet with the messages, or the phone's share menu at
 * once when the event is no longer to come. The link goes in the message: Android ignores `url`, and iOS shows the message with it.
 */
export function ShareEventButton({ event }: { event: ApiEvent }) {
  const { prefs } = useDeps();
  /** When Share was pressed, while the sheet is open. The messages are read at that moment, so they do not change under the person. */
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const still = useReducedMotion();
  const held = useSharedValue(0);
  const lift = useAnimatedStyle(() => ({
    transform: still ? [] : [{ translateY: -7 * held.get() }, { rotate: `${8 * held.get()}deg` }, { scale: 1 + 0.12 * held.get() }],
  }));
  const url = eventShareUrl(event.id, appLinkHost(), event.url);
  const link = copy.shareMessage(event.title, formatEventWhen(event.starts_at_local), url);
  const draftsAt = (now: number) => shareDrafts(event, url, now, copy.send);
  const drafts = openedAt === null ? null : draftsAt(openedAt);

  const send = async (draft: ShareDraft, message: string) => {
    const result = await Share.share({ message }).catch(() => null);
    const went = result?.action === Share.sharedAction;
    if (went) telemetry(prefs).track("event_shared", { event_id: event.id, draft });
    return went;
  };
  const press = () => {
    const now = Date.now();
    if (draftsAt(now)) setOpenedAt(now);
    else void send("link", link);
  };
  return (
    <>
      <Animated.View style={lift}>
        <IconButton
          icon={ShareNetwork}
          label={copy.share}
          onPress={press}
          onPressIn={() => held.set(withSpring(1, springs.snappy))}
          onPressOut={() => held.set(withSpring(0, springs.snappy))}
          onPhoto
          testID="share-event"
        />
      </Animated.View>
      {drafts ? <ShareSheet drafts={drafts} link={link} onSend={send} onClose={() => setOpenedAt(null)} /> : null}
    </>
  );
}

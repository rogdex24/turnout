import type { ApiEvent } from "@turnout/contract/events";
import { inviteName } from "@turnout/contract/inviteLink";
import { springs } from "@turnout/design-tokens";
import { ShareNetwork } from "phosphor-react-native";
import { useState } from "react";
import { Platform, Share } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from "react-native-reanimated";
import { telemetry } from "@/analytics";
import { openInApp } from "@/api/browser";
import { appLinkHost } from "@/api/nativeIntent";
import { askLanguage, keepAskLanguage } from "@/api/prefs";
import { event as copy } from "@/copy/event";
import { formatEventWhen } from "@/model/eventTime";
import { eventShareUrl } from "@/model/linking";
import { type AskLanguage, type ShareDraft, shareDrafts } from "@/model/shareDrafts";
import { useDeps } from "@/providers/AppProviders";
import { useMe } from "@/providers/hooks";
import { IconButton } from "@/ui/primitives/IconButton";
import { ShareSheet, type ShareSheetProps } from "./ShareSheet";

/**
 * Share on the poster, beside Back. It lifts off under the finger and opens the sheet with the messages, or the phone's share menu at
 * once when the event is no longer to come. The link goes in the message: Android ignores `url`, and iOS shows the message with it.
 */
export function ShareEventButton({ event }: { event: ApiEvent }) {
  const { prefs } = useDeps();
  const firstName = useMe().data?.profile.firstName;
  /** The messages as they were when Share was pressed, while the sheet is open: fresher facts do not change them under the person. */
  const [open, setOpen] = useState<Pick<ShareSheetProps, "drafts" | "link" | "firstLanguage"> | null>(null);
  const still = useReducedMotion();
  const held = useSharedValue(0);
  const lift = useAnimatedStyle(() => ({
    transform: still ? [] : [{ translateY: -7 * held.get() }, { rotate: `${8 * held.get()}deg` }, { scale: 1 + 0.12 * held.get() }],
  }));

  const send = async (draft: ShareDraft, message: string, named: boolean, language: AskLanguage | null) => {
    const result = await Share.share({ message }).catch(() => null);
    const went = result?.action === Share.sharedAction;
    if (went) telemetry(prefs).track("event_shared", { event_id: event.id, draft, named, language });
    // Android says "shared" as its menu opens, before anything is picked, so there the sheet keeps the person's words.
    return went && Platform.OS !== "android";
  };
  const press = () => {
    const url = eventShareUrl(event.id, appLinkHost(), event.url);
    const link = copy.shareMessage(event.title, formatEventWhen(event.starts_at_local), url);
    const drafts = shareDrafts(event, url, Date.now(), copy.send.plan);
    if (drafts) setOpen({ drafts, link, firstLanguage: askLanguage(prefs) });
    else void send("link", link, false, null);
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
      {open ? (
        <ShareSheet
          {...open}
          // Not kept with the rest: after a link opened the app, the name can come while the sheet is already open.
          from={inviteName(firstName ?? "")}
          onLanguage={(language) => keepAskLanguage(prefs, language)}
          onSend={send}
          onSee={(url) => void openInApp(url)}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  );
}

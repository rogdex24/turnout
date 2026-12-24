import type { ApiEventDetail } from "@turnout/contract/events";
import { ShareNetwork } from "phosphor-react-native";
import { Share } from "react-native";
import { telemetry } from "@/analytics";
import { appLinkHost } from "@/api/nativeIntent";
import { event as copy } from "@/copy/event";
import { formatEventWhen } from "@/model/eventTime";
import { eventShareUrl } from "@/model/linking";
import { useDeps } from "@/providers/AppProviders";
import { IconButton } from "@/ui/primitives/IconButton";

/** The text the share sheet gets: title, the IST date as the event page writes it, and a link that opens the app where installed. */
export function eventShareMessage(event: ApiEventDetail, linkHost: string | null): string {
  return copy.shareMessage(event.title, formatEventWhen(event.starts_at_local), eventShareUrl(event.id, linkHost, event.url));
}

/** Share on the poster, beside Back. The link goes in the message: Android ignores `url`, and iOS shows the message with it. */
export function ShareEventButton({ event }: { event: ApiEventDetail }) {
  const { prefs } = useDeps();
  const share = async () => {
    const result = await Share.share({ message: eventShareMessage(event, appLinkHost()) }).catch(() => null);
    if (result?.action === Share.sharedAction) telemetry(prefs).track("event_shared", { event_id: event.id });
  };
  return <IconButton icon={ShareNetwork} label={copy.share} onPress={() => void share()} onPhoto testID="share-event" />;
}

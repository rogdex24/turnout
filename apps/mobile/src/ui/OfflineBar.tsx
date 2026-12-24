import { WifiSlash } from "phosphor-react-native";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { common } from "@/copy/common";
import { FadeIn } from "./motion";
import { Icon } from "./primitives/Icon";
import { Text } from "./primitives/Text";

/** One failed request is not an outage: the bar waits this long before it shows, and once up it stays long enough to read. */
export const OFFLINE_SHOW_AFTER_MS = 1500;
export const OFFLINE_STAY_MS = 3000;

/** A dark strip over the page while the phone has no connection, with no light in it. A page opened offline has it at once. */
export function OfflineBar({ offline = true }: { offline?: boolean }) {
  const [shown, setShown] = useState(offline);
  const shownAt = useRef(0);
  useEffect(() => {
    if (offline === shown) return;
    const wait = offline ? OFFLINE_SHOW_AFTER_MS : Math.max(0, shownAt.current + OFFLINE_STAY_MS - performance.now());
    const timer = setTimeout(() => {
      shownAt.current = performance.now();
      setShown(offline);
    }, wait);
    return () => clearTimeout(timer);
  }, [offline, shown]);

  if (!shown) return null;
  return (
    <FadeIn>
      <View
        accessibilityRole="alert"
        accessible
        accessibilityLabel={common.offlineBar}
        className="mx-4 my-1 flex-row items-center gap-2.5 rounded-card border border-line bg-surface-raised px-4 py-2.5"
      >
        <Icon icon={WifiSlash} size="sm" tone="muted" />
        <Text variant="meta" className="flex-1">
          {common.offlineBar}
        </Text>
      </View>
    </FadeIn>
  );
}

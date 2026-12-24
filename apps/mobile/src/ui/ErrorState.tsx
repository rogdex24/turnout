import { WarningCircle, WifiSlash } from "phosphor-react-native";
import { ScrollView, View } from "react-native";
import { common } from "@/copy/common";
import { LitIcon } from "./LitIcon";
import { Button } from "./primitives/Button";
import { Text } from "./primitives/Text";

export interface ErrorStateProps {
  /** Offline reads as a connection problem; anything else as a problem on our side. */
  kind?: "offline" | "server" | "rate_limited" | "other";
  /** Overrides the standard sentence for the kind. */
  message?: string;
  onRetry?: () => void;
  /** Try again was pressed and the answer is not in yet: the button is busy and the page stays as it is. */
  retrying?: boolean;
}

const MESSAGE = {
  offline: common.errorOffline,
  server: common.errorServer,
  rate_limited: common.errorRateLimited,
  other: common.errorGeneric,
} as const;

/** A request failed: one plain sentence and a retry. Never red, never a code. The title and the sentence read as one alert, and the
 * retry sits outside that group, because iOS hides every child of an accessible view from VoiceOver. */
export function ErrorState({ kind = "other", message, onRetry, retrying = false }: ErrorStateProps) {
  const text = message ?? MESSAGE[kind];
  return (
    // On the search screen the keyboard is up, and the first tap would only put it away.
    <ScrollView contentContainerClassName="grow items-center justify-center px-6 py-4" keyboardShouldPersistTaps="handled">
      <View className="items-center" accessibilityRole="alert" accessible accessibilityLabel={`${common.errorTitle}. ${text}`}>
        <LitIcon icon={kind === "offline" ? WifiSlash : WarningCircle} calm />
        <Text variant="title-large" className="mt-1 text-center">
          {common.errorTitle}
        </Text>
        <Text variant="body" className="mt-2 text-center text-muted">
          {text}
        </Text>
      </View>
      {onRetry ? <Button variant="secondary" className="mt-5" title={common.retry} loading={retrying} onPress={onRetry} /> : null}
    </ScrollView>
  );
}

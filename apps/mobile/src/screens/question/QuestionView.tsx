import type { Icon as PhosphorIcon } from "phosphor-react-native";
import { ScrollView, View } from "react-native";
import { Button } from "@/ui/primitives/Button";
import { Icon } from "@/ui/primitives/Icon";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";

export interface QuestionViewProps {
  icon: PhosphorIcon;
  copy: { title: string; body: string; note: string; yes: string; no?: string };
  onYes: () => void;
  /** Left out, there is one button. Apple allows no way past a screen that comes before the phone's own question. */
  onNo?: () => void;
  /** The yes is the filled button. Left out, the two buttons are equal. */
  primary?: boolean;
  /** The yes is being carried out. */
  busy?: boolean;
  /** The screen's id. The buttons add `-yes` and `-no` to it. */
  testID: string;
}

/** One question before the app opens. The text scrolls and the buttons stay at the foot. */
export function QuestionView({ icon, copy, onYes, onNo, primary = false, busy = false, testID }: QuestionViewProps) {
  return (
    <SafeAreaView className="flex-1 bg-bg" edges={["top", "bottom"]} testID={testID}>
      <ScrollView className="flex-1" contentContainerClassName="px-5 pt-8 pb-6">
        <Icon icon={icon} tone="muted" />
        <Text variant="display" className="mt-3" accessibilityRole="header">
          {copy.title}
        </Text>
        <Text variant="body" className="mt-3">
          {copy.body}
        </Text>
        <Text variant="body" className="mt-3 text-muted">
          {copy.note}
        </Text>
      </ScrollView>
      <View className="gap-3 px-4 pb-3">
        <Button variant={primary ? "primary" : "secondary"} title={copy.yes} onPress={onYes} loading={busy} testID={`${testID}-yes`} />
        {onNo && copy.no ? <Button variant="secondary" title={copy.no} onPress={onNo} testID={`${testID}-no`} /> : null}
      </View>
    </SafeAreaView>
  );
}

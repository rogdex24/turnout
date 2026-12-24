import type { Icon as PhosphorIcon } from "phosphor-react-native";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { BlurHeadline } from "@/ui/fx/BlurHeadline";
import { LitBadge } from "@/ui/LitBadge";
import { FadeIn } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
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

/** One question before the app opens, on the stage like the steps around it. The text scrolls and the buttons stay at the foot. */
export function QuestionView({ icon, copy, onYes, onNo, primary = false, busy = false, testID }: QuestionViewProps) {
  const { height } = useWindowDimensions();
  return (
    <SafeAreaView className="flex-1" edges={["top", "bottom"]} testID={testID}>
      <ScrollView className="flex-1" contentContainerClassName="px-5 pt-8 pb-6">
        <LitBadge icon={icon} />
        <View className="mt-5">
          <BlurHeadline lines={copy.title.split("\n")} maxSize={Math.min(72, height * 0.085)} />
        </View>
        <FadeIn delay={300}>
          <Text variant="body" className="mt-3 text-on-photo">
            {copy.body}
          </Text>
          <Text variant="body" className="mt-3 text-stage-muted">
            {copy.note}
          </Text>
        </FadeIn>
      </ScrollView>
      <View className="gap-3 px-5 pb-3">
        <Button variant={primary ? "primary" : "secondary"} title={copy.yes} onPress={onYes} loading={busy} testID={`${testID}-yes`} />
        {onNo && copy.no ? <Button variant="secondary" title={copy.no} onPress={onNo} testID={`${testID}-no`} /> : null}
      </View>
    </SafeAreaView>
  );
}

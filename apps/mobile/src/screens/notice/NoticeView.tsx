import type { ConfigResponse } from "@turnout/contract/app/config";
import { NOTICE_PARAGRAPHS } from "@turnout/contract/app/notice";
import { colors as palette } from "@turnout/design-tokens";
import type { ReactNode } from "react";
import { ActivityIndicator, ScrollView, useWindowDimensions, View } from "react-native";
import { common } from "@/copy/common";
import { notice } from "@/copy/notice";
import { cn } from "@/ui/cn";
import { BlurHeadline } from "@/ui/fx/BlurHeadline";
import { fade } from "@/ui/fx/light";
import { EDGE } from "@/ui/IconWell";
import { FadeIn, Reveal, Swap } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";
import { useColors } from "@/ui/theme";

export type GrievanceState = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; officer: ConfigResponse["grievance"] };

export interface NoticeViewProps {
  grievance: GrievanceState;
  onRetryGrievance: () => void;
  onAgree: () => void;
  agreeing?: boolean;
  /** Signed in, and the notice moved since this person agreed. */
  changed?: boolean;
  /** One sentence above the button, from the agree call. */
  error?: string | null;
}

/** Under the words as they go behind the button. */
const FADE = `linear-gradient(180deg, ${fade(palette.dark.stage, 0)}, ${palette.dark.stage})`;

/** The privacy notice, read before the phone screen. The grievance officer's block comes from the server, and agreeing waits for it, so nobody agrees to a notice with its contact missing. */
export function NoticeView({ grievance, onRetryGrievance, onAgree, agreeing = false, changed = false, error = null }: NoticeViewProps) {
  const colors = useColors();
  const { height } = useWindowDimensions();
  return (
    <SafeAreaView className="flex-1" edges={["top", "bottom"]} testID="notice">
      <ScrollView className="flex-1" contentContainerClassName="px-5 pt-6 pb-16">
        <BlurHeadline lines={(changed ? notice.titleChanged : notice.title).split("\n")} maxSize={Math.min(64, height * 0.075)} />
        <FadeIn delay={300}>
          <Text variant="body" className="mt-1 text-stage-muted">
            {changed ? notice.leadChanged : notice.lead}
          </Text>
        </FadeIn>
        <View className="mt-6 gap-3">
          {NOTICE_PARAGRAPHS.map((paragraph, i) => (
            <Reveal key={paragraph} index={i + 2}>
              <Card>
                <Paragraph text={paragraph} />
              </Card>
            </Reveal>
          ))}
        </View>
        <Card className="mt-3" testID="grievance">
          <Text variant="title" accessibilityRole="header">
            {notice.grievanceTitle}
          </Text>
          <Swap on={grievance.kind}>
            {grievance.kind === "ready" ? (
              <>
                <Text variant="body" className="mt-2 text-muted">
                  {notice.grievanceIntro}
                </Text>
                <OfficerLine label={notice.grievanceLabels.name} value={grievance.officer.name} />
                <OfficerLine label={notice.grievanceLabels.address} value={grievance.officer.address} />
                <OfficerLine label={notice.grievanceLabels.email} value={grievance.officer.email} />
                <OfficerLine label={notice.grievanceLabels.phone} value={grievance.officer.phone} />
              </>
            ) : null}
            {grievance.kind === "loading" ? (
              <View className="mt-3 flex-row items-center gap-3" accessible accessibilityLabel={notice.grievanceLoading}>
                <ActivityIndicator color={colors.muted} />
                <Text variant="body" className="flex-1 text-muted">
                  {notice.grievanceLoading}
                </Text>
              </View>
            ) : null}
            {grievance.kind === "failed" ? (
              <View className="mt-2" accessibilityRole="alert">
                <Text variant="body" className="text-muted">
                  {notice.grievanceFailed}
                </Text>
                <TextButton title={common.retry} onPress={onRetryGrievance} className="mt-1 self-start" testID="grievance-retry" />
              </View>
            ) : null}
          </Swap>
        </Card>
      </ScrollView>
      <View className="px-5 pb-3">
        <View className="absolute inset-x-0 -top-16 h-16" style={{ backgroundImage: FADE }} pointerEvents="none" />
        {error ? (
          <FadeIn>
            <Text variant="meta" className="mb-3 text-center" accessibilityLiveRegion="polite" testID="notice-error">
              {error}
            </Text>
          </FadeIn>
        ) : null}
        <Button
          title={notice.agree}
          accessibilityHint={notice.agreeHint}
          onPress={onAgree}
          loading={agreeing}
          disabled={grievance.kind !== "ready"}
          testID="agree"
        />
      </View>
    </SafeAreaView>
  );
}

/** One part of the notice, with a hairline along its top. */
export function Card({ children, className, testID }: { children: ReactNode; className?: string; testID?: string }) {
  return (
    <View
      className={cn("overflow-hidden rounded-card border border-line bg-surface px-4 py-4", className)}
      style={{ boxShadow: EDGE }}
      testID={testID}
    >
      {children}
    </View>
  );
}

/** The words as they are in the contract. Where a paragraph opens by naming its subject ("Why:"), that part is bold. */
export function Paragraph({ text }: { text: string }) {
  const [, subject = "", rest = text] = /^([^:.]{1,24}:)(.*)$/s.exec(text) ?? [];
  return (
    <Text variant="body" className="text-on-photo/85">
      {subject ? <Text className="font-semibold text-on-photo">{subject}</Text> : null}
      {rest}
    </Text>
  );
}

function OfficerLine({ label, value }: { label: string; value: string }) {
  return (
    <View className="mt-3" accessible accessibilityLabel={`${label}, ${value}`}>
      <Text variant="label" className="text-muted">
        {label}
      </Text>
      <Text variant="body" selectable>
        {value}
      </Text>
    </View>
  );
}

import type { PassportStamp } from "@turnout/contract/app/reviews";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { passport } from "@/copy/passport";
import { stampDate } from "@/model/passport";
import { LiftSheet, useLiftFoot } from "@/ui/fx/LiftSheet";
import { FadeIn, Swap } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";

const copy = passport.sheet;

export interface StampSheetProps {
  stamp: PassportStamp;
  onOpenEvent: (id: string) => void;
  /** "refused" while we hold their review back: the evening stays then. */
  onRemove: () => Promise<"removed" | "refused" | "failed">;
  onClose: () => void;
}

/** One evening: what it was, the way to its page, and a way to have us forget it. */
export function StampSheet({ stamp, onOpenEvent, onRemove, onClose }: StampSheetProps) {
  const foot = useLiftFoot();
  const [step, setStep] = useState<"facts" | "ask" | "removing" | "refused" | "failed">("facts");
  const { openId } = stamp;
  return (
    <LiftSheet short title={stamp.title} onClose={onClose} testID="stamp">
      {(leave) => {
        const remove = async () => {
          setStep("removing");
          const result = await onRemove();
          if (result === "removed") leave(onClose);
          else setStep(result);
        };
        const asking = step === "ask" || step === "removing" || step === "failed";
        return (
          <ScrollView
            className="grow-0"
            contentContainerClassName="gap-4 px-5 pt-2"
            contentContainerStyle={{ paddingBottom: foot }}
            bounces={false}
          >
            <View>
              {stamp.hostName ? <Text variant="body">{stamp.hostName}</Text> : null}
              <Text variant="body" className="text-stage-muted">
                {stampDate(stamp)}
              </Text>
            </View>
            <Swap on={asking ? "ask" : step} className="gap-2">
              {step === "refused" ? (
                <Text variant="body" accessibilityLiveRegion="polite">
                  {copy.refused}
                </Text>
              ) : asking ? (
                <>
                  <Text variant="body" accessibilityLiveRegion="polite">
                    {copy.ask}
                  </Text>
                  {step === "failed" ? (
                    <FadeIn>
                      <Text variant="meta" className="text-stage-muted" accessibilityLiveRegion="polite">
                        {copy.failed}
                      </Text>
                    </FadeIn>
                  ) : null}
                  <Button
                    variant="secondary"
                    title={copy.remove}
                    loading={step === "removing"}
                    onPress={() => void remove()}
                    className="mt-2"
                    testID="stamp-remove-yes"
                  />
                  <TextButton title={copy.keep} disabled={step === "removing"} onPress={() => setStep("facts")} testID="stamp-keep" />
                </>
              ) : (
                <>
                  {openId ? (
                    <Button
                      title={copy.open}
                      onPress={() =>
                        leave(() => {
                          onClose();
                          onOpenEvent(openId);
                        })
                      }
                      testID="stamp-open"
                    />
                  ) : null}
                  <TextButton title={copy.remove} onPress={() => setStep("ask")} testID="stamp-remove" />
                </>
              )}
            </Swap>
          </ScrollView>
        );
      }}
    </LiftSheet>
  );
}

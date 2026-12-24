import { ClipboardText, WhatsappLogo } from "phosphor-react-native";
import { KeyboardAvoidingView, Platform, ScrollView, useWindowDimensions, View } from "react-native";
import { signin } from "@/copy/signin";
import { OTP } from "@/model/otpFlow";
import { BackBar } from "@/ui/BackBar";
import { CodeEntry } from "@/ui/CodeEntry";
import { BlurHeadline } from "@/ui/fx/BlurHeadline";
import { FadeIn } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { Note } from "@/ui/primitives/Note";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";
import { isLargeText, scaledMetrics, useFontScale } from "@/ui/textScale";

export interface CodeViewProps {
  /** The number the code went to, as it reads on screen: "+91 55501 00123". */
  phoneLabel: string;
  value: string;
  onChangeText: (digits: string) => void;
  /** The code is being checked: the boxes are held and the screen says so. */
  checking?: boolean;
  /** `value` is a code the server refused: its digits show muted and the next key starts a new one. */
  refused?: boolean;
  /** A new code is being sent. */
  resending?: boolean;
  /** One sentence under the boxes: a wrong code, a limit, a refusal. */
  message?: string | null;
  /** The number is not on WhatsApp: the boxes give way to a note and Change number is the only action. */
  notOnWhatsApp?: boolean;
  /** The minute has passed (or the code was cancelled): show "Not there yet? Send again". */
  askAgain?: boolean;
  /** Seconds until Send again works; 0 when it works now. */
  resendInSeconds?: number;
  onSendAgain: () => void;
  onPaste: () => void;
  onChangeNumber: () => void;
  onBack: () => void;
}

/** The code step: six boxes, Change number, Paste, and after a minute "Not there yet? Send again". Typing and paste always work. */
export function CodeView({
  phoneLabel,
  value,
  onChangeText,
  checking = false,
  refused = false,
  resending = false,
  message = null,
  notOnWhatsApp = false,
  askAgain = false,
  resendInSeconds = 0,
  onSendAgain,
  onPaste,
  onChangeNumber,
  onBack,
}: CodeViewProps) {
  const entered = refused ? 0 : value.length;
  const line = checking ? signin.code.checking : resending ? signin.code.resending : message;
  // At a large text size the prompt, its countdown and Paste no longer fit one row on a narrow phone, so Paste goes under them.
  const scale = useFontScale();
  const large = isLargeText(scale);
  const size = Math.min(68, useWindowDimensions().height * 0.08);
  return (
    <SafeAreaView className="flex-1" testID="code" edges={["top", "bottom"]}>
      <BackBar onBack={onBack} />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} className="flex-1">
        <ScrollView className="flex-1" contentContainerClassName="px-5 pt-1" keyboardShouldPersistTaps="handled">
          {notOnWhatsApp ? (
            <>
              <BlurHeadline lines={signin.code.notOnWhatsApp.title.split("\n")} maxSize={size} />
              <Note icon={WhatsappLogo} className="mt-5">
                {signin.code.notOnWhatsApp.body}
              </Note>
              <Button title={signin.code.changeNumber} onPress={onChangeNumber} className="mt-6" testID="change-number" />
            </>
          ) : (
            <>
              <BlurHeadline lines={[signin.code.title]} maxSize={size} />
              <FadeIn delay={300}>
                <Text variant="body" tabular className="mt-1 text-stage-muted">
                  {signin.code.lead(phoneLabel)}
                </Text>
              </FadeIn>
              <TextButton
                link
                title={signin.code.changeNumber}
                onPress={onChangeNumber}
                className="-ml-3 self-start"
                testID="change-number"
              />
              <View className="mt-4">
                <CodeEntry
                  value={value}
                  onChangeText={onChangeText}
                  length={OTP.codeLength}
                  label={signin.code.codeLabel}
                  progress={signin.code.codeProgress(entered, OTP.codeLength)}
                  busy={checking}
                  refused={refused}
                  autoFocus
                  testID="code-field"
                />
              </View>
              {/* Room for one line is always kept. The Text stays while its words change, so a live region says each. */}
              <View className="mt-3" style={{ minHeight: scaledMetrics("meta", scale).lineHeight }}>
                {line ? (
                  <FadeIn>
                    <Text variant="meta" accessibilityLiveRegion="polite" testID="code-message">
                      {line}
                    </Text>
                  </FadeIn>
                ) : null}
              </View>
              <View
                className={large ? "mt-4 -mr-3 flex-col items-start gap-2" : "mt-4 -mr-3 flex-row items-center justify-between"}
                testID="code-actions"
              >
                {askAgain ? (
                  <FadeIn className="shrink flex-row flex-wrap items-center" testID="code-ask-again">
                    <Text variant="body" className="text-stage-muted">
                      {signin.code.notThereYet}
                    </Text>
                    <TextButton
                      title={resendInSeconds > 0 ? signin.code.sendAgainIn(resendInSeconds) : signin.code.sendAgain}
                      onPress={onSendAgain}
                      disabled={resendInSeconds > 0 || resending || checking}
                      className="pl-2"
                      testID="send-again"
                    />
                  </FadeIn>
                ) : large ? null : (
                  <View />
                )}
                <TextButton icon={ClipboardText} title={signin.code.paste} onPress={onPaste} disabled={checking} testID="paste-code" />
              </View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

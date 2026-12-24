import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { deleteAccount } from "@/copy/deleteAccount";
import { signin } from "@/copy/signin";
import { OTP } from "@/model/otpFlow";
import { BackBar } from "@/ui/BackBar";
import { CodeEntry } from "@/ui/CodeEntry";
import { FadeIn, Swap } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";
import { scaledMetrics, useFontScale } from "@/ui/textScale";
import { PageTitle } from "./SettingsPage";

const copy = deleteAccount;

export type DeleteStep = "explain" | "confirm" | "code";

export interface DeleteAccountViewProps {
  step: DeleteStep;
  /** The last four digits of the number the code goes to; empty when the account does not say. */
  last4: string;
  code: string;
  onCodeChange: (digits: string) => void;
  /** `code` was refused: its digits show muted and the next key starts a new one. */
  refused?: boolean;
  /** The code is being sent. */
  sending?: boolean;
  /** The code was sent and the account is being deleted. */
  deleting?: boolean;
  /** One sentence: a wrong code, a limit, a failed send. */
  message?: string | null;
  onContinue: () => void;
  onSend: () => void;
  onSendAgain: () => void;
  /** Seconds until a new code can be sent; 0 when it can go now. */
  resendInSeconds?: number;
  /** Leaves the flow with the account untouched. */
  onKeep: () => void;
  onBack: () => void;
}

/**
 * Delete account, in three steps on one route. Explain: what goes and what stays, from the data map. Confirm: one plain question and
 * the number the code goes to. Code: the six digits from WhatsApp. Keeping the account is always one tap and worded as a neutral choice.
 */
export function DeleteAccountView({
  step,
  last4,
  code,
  onCodeChange,
  refused = false,
  sending = false,
  deleting = false,
  message = null,
  onContinue,
  onSend,
  onSendAgain,
  resendInSeconds = 0,
  onKeep,
  onBack,
}: DeleteAccountViewProps) {
  const scale = useFontScale();
  return (
    <SafeAreaView className="flex-1 bg-bg" testID="settings-delete-account" edges={["top", "bottom"]}>
      <BackBar onBack={onBack} />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} className="flex-1">
        <ScrollView className="flex-1" contentContainerClassName="gap-5 px-5 pb-6" keyboardShouldPersistTaps="handled">
          {/* The code step is not in the Swap: its field takes the focus as it arrives, so it is never drawn at zero opacity. */}
          <Swap on={step} className="gap-5">
            {step === "explain" ? (
              <>
                <View testID="delete-explain">
                  <PageTitle>{copy.title}</PageTitle>
                  <Text variant="body" className="mt-2 text-muted">
                    {copy.lead}
                  </Text>
                </View>
                <List title={copy.erasedTitle} items={copy.erased} testID="delete-erased" />
                <List title={copy.keptTitle} items={copy.kept} testID="delete-kept" />
                <Button title={copy.continue} onPress={onContinue} testID="delete-continue" />
              </>
            ) : step === "confirm" ? (
              <>
                <View testID="delete-confirm">
                  <PageTitle>{copy.confirm.title}</PageTitle>
                  <Text variant="body" className="mt-2 text-muted">
                    {copy.confirm.body(last4)}
                  </Text>
                </View>
                {message ? (
                  <Text variant="meta" accessibilityLiveRegion="polite" testID="delete-message">
                    {message}
                  </Text>
                ) : null}
                <View className="gap-3">
                  <Button title={copy.confirm.send} onPress={onSend} loading={sending} testID="delete-send" />
                  <Button variant="secondary" title={copy.confirm.keep} onPress={onKeep} disabled={sending} testID="delete-keep" />
                </View>
              </>
            ) : null}
          </Swap>

          {step === "code" ? (
            <>
              <FadeIn testID="delete-code">
                <PageTitle>{copy.code.title}</PageTitle>
                <Text variant="body" className="mt-2 text-muted">
                  {copy.code.lead(last4)}
                </Text>
              </FadeIn>
              <CodeEntry
                value={code}
                onChangeText={onCodeChange}
                length={OTP.codeLength}
                label={signin.code.codeLabel}
                progress={signin.code.codeProgress(refused ? 0 : code.length, OTP.codeLength)}
                busy={deleting}
                refused={refused}
                autoFocus
                testID="delete-code-field"
              />
              {/* Room for one line is always kept. The Text stays while its words change, so a live region says each. */}
              <View style={{ minHeight: scaledMetrics("meta", scale).lineHeight }}>
                {deleting || message ? (
                  <FadeIn>
                    <Text variant="meta" accessibilityLiveRegion="polite" testID="delete-message">
                      {deleting ? copy.code.deleting : message}
                    </Text>
                  </FadeIn>
                ) : null}
              </View>
              <View className="items-start">
                <TextButton
                  title={resendInSeconds > 0 ? copy.code.resendIn(resendInSeconds) : copy.code.resend}
                  onPress={onSendAgain}
                  disabled={deleting || sending || resendInSeconds > 0}
                  className="-ml-3"
                  testID="delete-resend"
                />
                <TextButton title={copy.code.change} onPress={onKeep} disabled={deleting} className="-ml-3" testID="delete-keep" />
              </View>
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function List({ title, items, testID }: { title: string; items: readonly string[]; testID: string }) {
  return (
    <View className="gap-2" testID={testID}>
      <Text variant="title" accessibilityRole="header">
        {title}
      </Text>
      {items.map((item) => (
        <Text key={item} variant="body">
          {`•  ${item}`}
        </Text>
      ))}
    </View>
  );
}

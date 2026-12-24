import { useIsFocused } from "expo-router";
import { type ComponentRef, useContext, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, type TextInput, useWindowDimensions, View } from "react-native";
import { signin } from "@/copy/signin";
import { AutoFocusContext, FOCUS_MS } from "@/ui/autoFocus";
import { BackBar } from "@/ui/BackBar";
import { BlurHeadline } from "@/ui/fx/BlurHeadline";
import { FadeIn } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { CountrySheet } from "./CountrySheet";
import { PhoneField } from "./PhoneField";
import type { Country, PhoneDraft } from "./phone";

/** The number takes the keyboard back once the sheet's window is gone; asked for sooner, the phone ignores it. */
const FOCUS_BACK_MS = 80;

export interface PhoneViewProps {
  value: PhoneDraft;
  onChangeText: (text: string) => void;
  onCountry: (country: Country) => void;
  onSend: () => void;
  /** The number is whole: the tick shows. */
  complete?: boolean;
  /** The code is being sent. The field keeps the keyboard, so the screen is what ignores typing. */
  sending?: boolean;
  /** The code is on its way: the button keeps its tick until the next step is up. */
  sent?: boolean;
  /** One sentence under the field: what is wrong with the number, or `sendFailureText`. */
  error?: string | null;
  /** Counts the numbers that would not do. Each one shakes the row. */
  wrong?: number;
  /** True when this phone has no WhatsApp app: the help line then says the code can go to another phone. */
  noWhatsApp?: boolean;
  /** Left out when there is nowhere to go back to. */
  onBack?: () => void;
}

/** The phone number step, on the stage: the country beside the number, the WhatsApp line, and Send code docked above the keyboard. */
export function PhoneView({
  value,
  onChangeText,
  onCountry,
  onSend,
  complete = false,
  sending = false,
  sent = false,
  error = null,
  wrong = 0,
  noWhatsApp = false,
  onBack,
}: PhoneViewProps) {
  const { height } = useWindowDimensions();
  const [picking, setPicking] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // The number asks for the keyboard when the step opens, and again when the person comes back from the code.
  const focused = useIsFocused();
  const focusAllowed = useContext(AutoFocusContext);
  useEffect(() => {
    if (!focused || !focusAllowed) return;
    const timer = setTimeout(() => input.current?.focus(), FOCUS_MS);
    return () => clearTimeout(timer);
  }, [focused, focusAllowed]);
  const closeSheet = () => {
    setPicking(false);
    setTimeout(() => input.current?.focus(), FOCUS_BACK_MS);
  };
  const help = noWhatsApp ? signin.phone.noWhatsApp : signin.phone.help;
  return (
    <SafeAreaView className="flex-1" testID="sign-in" edges={["top", "bottom"]}>
      {onBack ? <BackBar onBack={onBack} /> : <View className="h-14" />}
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} className="flex-1">
        <ScrollView className="flex-1" contentContainerClassName="px-5 pt-1 pb-6" keyboardShouldPersistTaps="handled">
          <BlurHeadline lines={signin.phone.title.split("\n")} maxSize={Math.min(68, height * 0.08)} />
          <FadeIn delay={420}>
            <Text variant="body" className="mt-1 text-stage-muted">
              {signin.phone.lead}
            </Text>
          </FadeIn>
          <PhoneField
            value={value}
            onChangeText={onChangeText}
            onCountry={() => setPicking(true)}
            onSubmit={onSend}
            hint={error ?? help}
            complete={complete}
            sending={sending || sent}
            wrong={wrong}
            inputRef={input}
          />
          <FadeIn key={error ?? "help"} className="mt-3">
            <Text
              variant="meta"
              className={error ? "text-on-photo" : "text-stage-muted"}
              accessibilityLiveRegion={error ? "polite" : "none"}
            >
              {error ?? help}
            </Text>
          </FadeIn>
        </ScrollView>
        <View className="px-5 pb-3">
          <Button title={signin.phone.send} onPress={onSend} loading={sending} done={sent} sheen={complete} testID="send-code" />
        </View>
      </KeyboardAvoidingView>
      {picking ? (
        <CountrySheet
          country={value.country}
          onPick={(country) => {
            onCountry(country);
            closeSheet();
          }}
          onClose={closeSheet}
        />
      ) : null}
    </SafeAreaView>
  );
}

import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, useWindowDimensions, View } from "react-native";
import { BackBar } from "@/ui/BackBar";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { displayFaceStyle, fitDisplaySize } from "@/ui/textScale";

const TITLE_MAX = 50;

/** The large heading of a page that is read, not looked at: the display face with no light in it. */
export function PageTitle({ children }: { children: string }) {
  const { width } = useWindowDimensions();
  const size = Math.min(TITLE_MAX, fitDisplaySize(children, width - 40, "display-poster", 2));
  return (
    <Text
      variant="display"
      allowFontScaling={false}
      className="font-display font-black uppercase"
      style={displayFaceStyle("display-poster", size)}
      accessibilityRole="header"
    >
      {children}
    </Text>
  );
}

export interface SettingsPageProps {
  title: string;
  /** A string is the muted line under the title. An element takes its place as given. */
  lead: ReactNode;
  onBack: () => void;
  testID: string;
  /** Fixed below the scroll, for the page's one action. */
  footer?: ReactNode;
  children: ReactNode;
}

/** The frame every settings page shares: back, a scrolling column with the title and lead first, and an optional footer. */
export function SettingsPage({ title, lead, onBack, testID, footer, children }: SettingsPageProps) {
  return (
    <View className="flex-1 bg-bg" testID={testID}>
      <SafeAreaView className="flex-1">
        <BackBar onBack={onBack} />
        {/* The footer action stays above the keyboard, so a page with a field (Social) can save without closing the keyboard first. */}
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} className="flex-1" testID={`${testID}-body`}>
          <ScrollView className="flex-1" contentContainerClassName="gap-5 px-5 pb-6" keyboardShouldPersistTaps="handled">
            <View>
              <PageTitle>{title}</PageTitle>
              {typeof lead === "string" ? (
                <Text variant="body" className="mt-2 text-muted">
                  {lead}
                </Text>
              ) : (
                lead
              )}
            </View>
            {children}
          </ScrollView>
          {footer ? <View className="border-t border-line bg-bg px-4 pb-3 pt-3">{footer}</View> : null}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

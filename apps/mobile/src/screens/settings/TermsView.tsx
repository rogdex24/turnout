import { TERMS_VERSION } from "@turnout/contract/app/terms";
import { View } from "react-native";
import { settings } from "@/copy/settings";
import { Text } from "@/ui/primitives/Text";
import { SettingsPage } from "./SettingsPage";

const copy = settings.terms;

/** Settings, terms of use: the same text as the site's /terms, with the review guidelines, in the app. */
export function TermsView({ onBack }: { onBack: () => void }) {
  return (
    <SettingsPage
      title={copy.title}
      lead={
        <Text variant="meta" className="mt-1 text-muted" testID="terms-version">
          {copy.version(TERMS_VERSION)}
        </Text>
      }
      onBack={onBack}
      testID="settings-terms"
    >
      {copy.sections.map((section) => (
        <View key={section.heading} className="gap-2">
          <Text variant="title" accessibilityRole="header">
            {section.heading}
          </Text>
          {section.paragraphs.map((paragraph) => (
            <Text key={paragraph} variant="body">
              {paragraph}
            </Text>
          ))}
        </View>
      ))}
    </SettingsPage>
  );
}

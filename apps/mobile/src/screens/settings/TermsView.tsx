import { TERMS_VERSION } from "@turnout/contract/app/terms";
import { View } from "react-native";
import { settings } from "@/copy/settings";
import { Card } from "@/screens/notice/NoticeView";
import { Reveal } from "@/ui/motion";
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
      <View className="gap-3">
        {copy.sections.map((section, i) => (
          <Reveal key={section.heading} index={i}>
            <Card>
              <View className="gap-2">
                <Text variant="title" accessibilityRole="header">
                  {section.heading}
                </Text>
                {section.paragraphs.map((paragraph) => (
                  <Text key={paragraph} variant="body" className="text-on-photo/85">
                    {paragraph}
                  </Text>
                ))}
              </View>
            </Card>
          </Reveal>
        ))}
      </View>
    </SettingsPage>
  );
}

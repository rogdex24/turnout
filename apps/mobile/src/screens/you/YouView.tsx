import { Bell, ChartBar, FileText, Headset, MapPin, MapPinLine, Scroll, SignOut, Trash, UserCircle } from "phosphor-react-native";
import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { home } from "@/copy/home";
import { you } from "@/copy/you";
import { Note } from "@/ui/primitives/Note";
import { Row } from "@/ui/primitives/Row";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { ToggleRow } from "@/ui/ToggleRow";

export type YouTarget = "profile" | "notifications" | "privacy" | "terms" | "grievance" | "deleteAccount";

export interface YouViewProps {
  /** The first name, or null before the profile is filled in. */
  firstName: string | null;
  /** We may use the phone's location. Null until the phone has said. */
  location: boolean | null;
  /** The person tapped Location and it is off for the whole phone, which this app's settings page cannot change. */
  phoneLocationOff: boolean;
  /** "Share usage data" is on. */
  usageData: boolean;
  /** The notice version this account agreed to. */
  noticeVersion: string;
  onOpen: (target: YouTarget) => void;
  onLocation: () => void;
  onUsageData: (next: boolean) => void;
  onSignOut: () => void;
}

/** The You tab: the profile, what we hold and where to write, and the way out. Every row is one tap. */
export function YouView(props: YouViewProps) {
  const { firstName, location, phoneLocationOff, usageData, noticeVersion, onOpen, onLocation, onUsageData, onSignOut } = props;
  return (
    <SafeAreaView className="flex-1 bg-bg" edges={["top"]} testID="you">
      <ScrollView className="flex-1" contentContainerClassName="pb-8" contentInsetAdjustmentBehavior="automatic">
        <Text variant="title-large" className="px-4 pt-4" accessibilityRole="header">
          {you.title}
        </Text>

        <Section title={you.sections.account}>
          <Row
            icon={UserCircle}
            title={you.profile}
            sub={firstName ?? undefined}
            caret
            onPress={() => onOpen("profile")}
            testID="you-profile"
          />
          <Row icon={Bell} title={you.notifications} caret onPress={() => onOpen("notifications")} testID="you-notifications" />
          <Row
            icon={MapPin}
            title={you.location.title}
            sub={location === null ? undefined : location ? you.location.on : you.location.off}
            caret
            onPress={onLocation}
            testID="you-location"
          />
          {phoneLocationOff ? (
            <Note icon={MapPinLine} live className="mx-4 mt-2">
              {home.near.off}
            </Note>
          ) : null}
        </Section>

        <Section title={you.sections.about}>
          <Row
            icon={FileText}
            title={you.privacy.title}
            sub={you.privacy.sub(noticeVersion)}
            caret
            onPress={() => onOpen("privacy")}
            testID="you-privacy"
          />
          <Row icon={Scroll} title={you.terms.title} sub={you.terms.sub} caret onPress={() => onOpen("terms")} testID="you-terms" />
          <Row icon={Headset} title={you.grievance} caret onPress={() => onOpen("grievance")} testID="you-grievance" />
          <ToggleRow
            icon={ChartBar}
            title={you.usage.title}
            sub={you.usage.sub}
            value={usageData}
            onValueChange={onUsageData}
            testID="you-usage"
          />
        </Section>

        <Section title={you.sections.leave}>
          <Row icon={SignOut} title={you.signOut} onPress={onSignOut} testID="you-sign-out" />
          <Row icon={Trash} title={you.deleteAccount} onPress={() => onOpen("deleteAccount")} testID="you-delete-account" />
        </Section>
      </ScrollView>
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="mt-5" accessibilityRole="none">
      <Text variant="label" className="px-4 pb-1 text-muted" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

import {
  Bell,
  Cards,
  ChartBar,
  FileText,
  Headset,
  MapPin,
  MapPinLine,
  Scroll,
  SignOut,
  Stamp,
  Trash,
  UserCircle,
} from "phosphor-react-native";
import type { ReactNode } from "react";
import { View } from "react-native";
import { home } from "@/copy/home";
import { passport } from "@/copy/passport";
import { you } from "@/copy/you";
import { useWave, type Wave, WaveRow } from "@/screens/home/wave";
import { LitPage, LitTitle, useLitPage } from "@/screens/LitPage";
import { Note } from "@/ui/primitives/Note";
import { Row } from "@/ui/primitives/Row";
import { Text } from "@/ui/primitives/Text";
import { ToggleRow } from "@/ui/ToggleRow";
import { YourInvite } from "./YourInvite";

export type YouTarget = "profile" | "passport" | "notifications" | "privacy" | "terms" | "grievance" | "deleteAccount";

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
  /** How many evenings are in the passport. Its row is there from the first one. */
  evenings: number;
  onOpen: (target: YouTarget) => void;
  onLocation: () => void;
  /** Opens the table game, which is a page of the website. */
  onGame: () => void;
  onUsageData: (next: boolean) => void;
  onSignOut: () => void;
}

/** The You tab: the person's own invite, the profile, what we hold and where to write, and the way out. Every row is one tap. */
export function YouView(props: YouViewProps) {
  const { firstName, location, phoneLocationOff, usageData, noticeVersion, evenings, onOpen, onLocation, onGame, onUsageData, onSignOut } =
    props;
  const page = useLitPage();
  const wave = useWave({ on: "you", settled: page.settled, lit: true, delay: 0 });
  return (
    <LitPage page={page} x={0.5} testID="you">
      <LitTitle page={page} title={you.title} />
      <YourInvite firstName={firstName} page={page} />

      <Section title={you.sections.account} wave={wave} index={0}>
        <Row
          icon={UserCircle}
          title={you.profile}
          sub={firstName ?? undefined}
          caret
          onPress={() => onOpen("profile")}
          testID="you-profile"
        />
        {evenings > 0 ? (
          <Row
            icon={Stamp}
            title={passport.title}
            sub={passport.evenings(evenings)}
            caret
            onPress={() => onOpen("passport")}
            testID="you-passport"
          />
        ) : null}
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

      <Section title={you.sections.about} wave={wave} index={1}>
        <Row icon={Cards} title={you.game.title} sub={you.game.sub} caret onPress={onGame} testID="you-game" />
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

      <Section title={you.sections.leave} wave={wave} index={2}>
        <Row lit={false} icon={SignOut} title={you.signOut} onPress={onSignOut} testID="you-sign-out" />
        <Row lit={false} icon={Trash} title={you.deleteAccount} onPress={() => onOpen("deleteAccount")} testID="you-delete-account" />
      </Section>
    </LitPage>
  );
}

function Section({ title, wave, index, children }: { title: string; wave: Wave; index: number; children: ReactNode }) {
  return (
    <WaveRow wave={wave} index={index} className="mt-6 px-4">
      <Text variant="label" className="pb-2 text-muted" accessibilityRole="header">
        {title}
      </Text>
      <View className="overflow-hidden rounded-card border border-line bg-surface py-1.5">{children}</View>
    </WaveRow>
  );
}

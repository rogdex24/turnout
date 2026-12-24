import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, useWindowDimensions, View, type ViewInstance } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { profile } from "@/copy/profile";
import type { ProfileDraft } from "@/model/profileForm";
import { BackBar } from "@/ui/BackBar";
import { BlurHeadline } from "@/ui/fx/BlurHeadline";
import { leaveCardAt } from "@/ui/fx/cardSpot";
import { CARD_RATIO, InviteCard } from "@/ui/fx/InviteCard";
import { InviteFace } from "@/ui/fx/InviteFace";
import { useStage } from "@/ui/fx/Stage";
import { useTilt } from "@/ui/fx/useTilt";
import { FadeIn, Swap } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { Field } from "@/ui/primitives/Field";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";

/** A sentence per place a problem belongs, so it shows next to the thing to fix. `form` is for what has no field. */
export interface ProfileErrors {
  firstName?: string;
  form?: string;
}

export interface ProfileViewProps {
  draft: ProfileDraft;
  errors?: ProfileErrors;
  saving?: boolean;
  /** The last save went through: a short line above the button says so. */
  saved?: boolean;
  /** Settings has a way back; the onboarding step does not. */
  onBack?: () => void;
  onFirstName: (text: string) => void;
  onSave: () => void;
}

/** The first name and a docked Save. On the stage, as the last step of signing up, the name goes onto the invite; in Settings it is a plain form. */
export function ProfileView(props: ProfileViewProps) {
  return useStage() ? <NameStep {...props} /> : <PlainForm {...props} />;
}

function PlainForm(props: ProfileViewProps) {
  return (
    <SafeAreaView className="flex-1 bg-bg" edges={["top", "bottom"]} testID="profile">
      {props.onBack ? <BackBar onBack={props.onBack} /> : null}
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} className="flex-1">
        <ScrollView className="flex-1" contentContainerClassName="gap-5 px-5 pb-6 pt-4" keyboardShouldPersistTaps="handled">
          <View>
            <Text variant="display" accessibilityRole="header">
              {profile.title}
            </Text>
            <Text variant="body" className="mt-2 text-muted">
              {profile.lead}
            </Text>
          </View>
          <NameField {...props} />
        </ScrollView>
        <Foot {...props} title={profile.save} />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** The card takes the room that is left and no less than this; past it the page scrolls. */
const LEAST_CARD = 132;
/** With less page than this (the keyboard is up) the headline gives its room to the card. */
const ROOMY = 470;

function NameStep(props: ProfileViewProps) {
  const { draft, saving = false } = props;
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const [page, setPage] = useState(height);
  const [area, setArea] = useState<number | null>(null);
  const box = useRef<ViewInstance>(null);
  const cardWidth = Math.round(Math.min(width * 0.68, 280));
  const fit = area === null ? 1 : Math.min(1, (area - 20) / (cardWidth * CARD_RATIO));

  const tilt = useTilt();
  const turn = useSharedValue(0);
  const lit = useSharedValue(1);
  const away = useSharedValue(1);
  const scale = useSharedValue(fit);
  useEffect(() => {
    away.set(still ? 0 : withDelay(260, withSpring(0, { damping: 15, stiffness: 90, mass: 1 })));
    return () => leaveCardAt(null);
  }, [away, still]);
  useEffect(() => {
    scale.set(still ? fit : withSpring(fit, { damping: 19, stiffness: 170, mass: 1 }));
  }, [scale, fit, still]);
  // Every letter makes the foil flare, and saving keeps it bright.
  const push = useStage()?.push;
  const length = draft.firstName.length;
  useEffect(() => {
    if (saving) lit.set(withTiming(2.4, { duration: 300 }));
    else if (length === 0 || still) lit.set(withTiming(1, { duration: 300 }));
    else lit.set(withSequence(withTiming(2.6, { duration: 80 }), withTiming(1.15, { duration: 700, easing: Easing.out(Easing.quad) })));
    push?.set(withTiming(saving ? 0.3 : Math.min(length, 8) * 0.005, { duration: 320 }));
  }, [length, saving, still, lit, push]);
  const card = useAnimatedStyle(() => ({
    transform: [
      { translateY: away.get() * height },
      { rotateZ: `${-3 + away.get() * 16}deg` },
      { scale: scale.get() * (1 + (lit.get() - 1) * 0.02) },
    ],
  }));

  return (
    <SafeAreaView className="flex-1" edges={["top", "bottom"]} testID="profile">
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} className="flex-1">
        <ScrollView
          className="flex-1"
          contentContainerClassName="grow px-5 pb-4"
          keyboardShouldPersistTaps="handled"
          onLayout={(event) => setPage(event.nativeEvent.layout.height)}
        >
          <View
            ref={box}
            className="grow"
            style={{ minHeight: LEAST_CARD }}
            onLayout={(event) => {
              setArea(event.nativeEvent.layout.height);
              box.current?.measureInWindow((x, y, w, h) =>
                leaveCardAt({ x: x + w / 2, y: y + h / 2, width: () => scale.get() * cardWidth }),
              );
            }}
          >
            <View className="absolute inset-0 items-center justify-center" pointerEvents="box-none">
              <Animated.View style={[{ marginVertical: -cardWidth }, card]}>
                <InviteCard
                  width={cardWidth}
                  tilt={tilt}
                  turn={turn}
                  lit={lit}
                  front={<InviteFace width={cardWidth} name={draft.firstName} typing />}
                />
              </Animated.View>
            </View>
          </View>
          {page > ROOMY ? <BlurHeadline lines={[profile.invite.title]} maxSize={Math.min(64, height * 0.075)} delay={400} /> : null}
          <FadeIn delay={420} className="mb-4 mt-1">
            <Text variant="body" className="text-on-photo/85">
              {profile.lead}
            </Text>
          </FadeIn>
          <NameField {...props} />
        </ScrollView>
        <Foot {...props} title={profile.invite.save} done={props.saved} sheen={draft.firstName.trim() !== ""} />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function NameField({ draft, errors = {}, saving = false, onFirstName }: ProfileViewProps) {
  return (
    <Field
      label={profile.firstName.label}
      value={draft.firstName}
      onChangeText={onFirstName}
      error={errors.firstName}
      autoCapitalize="words"
      autoComplete="given-name"
      textContentType="givenName"
      returnKeyType="done"
      editable={!saving}
      testID="first-name"
    />
  );
}

function Foot({
  errors = {},
  saving,
  saved = false,
  onSave,
  title,
  done,
  sheen,
}: ProfileViewProps & { title: string; done?: boolean; sheen?: boolean }) {
  return (
    <View className="px-5 pb-3">
      <Swap on={errors.form ?? saved}>
        {errors.form ? (
          <Text variant="meta" className="mb-3 text-center" accessibilityLiveRegion="polite" testID="form-error">
            {errors.form}
          </Text>
        ) : saved ? (
          <Text variant="meta" className="mb-3 text-center text-muted" accessibilityLiveRegion="polite" testID="saved">
            {profile.saved}
          </Text>
        ) : null}
      </Swap>
      <Button title={title} onPress={onSave} loading={saving} done={done} sheen={sheen} testID="save" />
    </View>
  );
}

import { Backpack, HandWaving, MapPin } from "phosphor-react-native";
import { useEffect, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { common } from "@/copy/common";
import { invite } from "@/copy/invite";
import { welcome } from "@/copy/welcome";
import { BlurHeadline } from "@/ui/fx/BlurHeadline";
import { Crowd } from "@/ui/fx/Crowd";
import { CARD_RATIO, CardBody, CardStub, InviteCard } from "@/ui/fx/InviteCard";
import { InviteFace } from "@/ui/fx/InviteFace";
import { Mark, SPLASH_MARK } from "@/ui/fx/Mark";
import { SlideToEnter } from "@/ui/fx/SlideToEnter";
import { type Scene, useScene, useStage } from "@/ui/fx/Stage";
import { useSettled, WhenCalm } from "@/ui/fx/useSettled";
import { useTilt } from "@/ui/fx/useTilt";
import { moments } from "@/ui/moments";
import { FadeIn } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { Icon } from "@/ui/primitives/Icon";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";

const COUNT = welcome.cards.length;
/** Where the light stands on each page: under the card, off to the side of its back, and behind the crowd. */
const SCENES: readonly Scene[] = [
  { level: 0.46, x: 0.5, y: 1.06 },
  { level: 0.42, x: 0.05, y: 0.08 },
  { level: 0.42, x: 0.5, y: 0.42 },
];
const BACK_ICONS = [MapPin, Backpack, HandWaving] as const;
/** The splash's frame holds while the two others turn up, then the mark goes to its place and the invite comes in. */
const GATHER_MS = 1000;
const SPRING = { damping: 17, stiffness: 95, mass: 1 };

export interface WelcomeViewProps {
  /** Skip, or the slide on the last page. */
  onDone: () => void;
  /** Start on another page (stories and tests). */
  initialIndex?: number;
}

/**
 * The way in, on the stage. It opens on the splash's own frame: one person, then two more turn up. Then the invite comes into the hand,
 * turns over to show what hosts tell a newcomer, and gives way to a crowd. Swipe or press Next; the last page is a slide to come in.
 */
export function WelcomeView({ onDone, initialIndex = 0 }: WelcomeViewProps) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const stage = useStage();
  const [index, setIndex] = useState(initialIndex);
  const opening = initialIndex === 0 && !still;
  const settled = useSettled(opening);
  const [open, setOpen] = useState(!opening);
  const last = index === COUNT - 1;
  const card = welcome.cards[index] ?? welcome.cards[0];
  useScene(open ? (SCENES[index] ?? { level: 0.6 }) : { level: settled ? 0.2 : 0, y: 0.98 });

  const cardWidth = Math.round(Math.min(width * 0.62, (height * 0.42) / CARD_RATIO));
  // The words under the card take what they need, so on a short phone the card shrinks to the room that is left on any page.
  const [room, setRoom] = useState<number | null>(null);
  const fit = room === null ? 1 : Math.max(0.3, Math.min(1, (room - 28) / (cardWidth * CARD_RATIO)));
  const tilt = useTilt(open);
  const turn = useSharedValue<number>(initialIndex);
  const lit = useSharedValue(1);
  const away = useSharedValue(opening ? 1 : 0);
  const gather = useSharedValue(opening ? 0 : 1);
  const slide = useSharedValue(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the opening plays once, when the screen first draws smoothly
  useEffect(() => {
    if (!opening || !settled) return;
    const timer = setTimeout(() => setOpen(true), GATHER_MS);
    return () => clearTimeout(timer);
  }, [settled]);
  // The words are drawn first. The card flies in once that is done, or the frames it costs would swallow the flight.
  const fly = () => {
    gather.set(withSpring(1, { damping: 20, stiffness: 110, mass: 1 }));
    away.set(withDelay(120, withSpring(0, SPRING)));
  };

  const go = (next: number) => {
    if (!open || next < 0 || next >= COUNT || next === index) return;
    moments.selection();
    setIndex(next);
    turn.set(still ? withTiming(next, { duration: 0 }) : withSpring(next, SPRING));
  };
  const swipe = Gesture.Pan()
    .activeOffsetX([-24, 24])
    .onEnd((event) => {
      if (Math.abs(event.translationX) > 50) scheduleOnRN(go, index + (event.translationX < 0 ? 1 : -1));
    });
  // The light rises with the slide, so the last page brightens under the thumb.
  const push = stage?.push;
  useAnimatedReaction(
    () => slide.get(),
    (at, before) => {
      if (before !== null && at !== before) push?.set(at * 0.7);
    },
  );

  const markTop = insets.top + 6;
  const markStyle = useAnimatedStyle(() => {
    const at = gather.get();
    const scale = 1 - at * 0.76;
    return { transform: [{ translateY: at * (markTop + SPLASH_MARK * 0.12 - height / 2) }, { scale }] };
  });
  const footStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, gather.get())) }));
  const cardStyle = useAnimatedStyle(() => {
    const back = Math.max(0, turn.get() - 1);
    return {
      opacity: 1 - Math.min(1, back * 1.15),
      transform: [
        { translateY: away.get() * height * 1.05 - back * 60 },
        { rotateZ: `${away.get() * -22 - 4}deg` },
        { scale: fit * (1 - back * 0.35) },
      ],
    };
  });

  return (
    <GestureDetector gesture={swipe}>
      <View className="flex-1" testID="welcome">
        <Animated.View
          className="absolute"
          style={[{ width: SPLASH_MARK, height: SPLASH_MARK, left: (width - SPLASH_MARK) / 2, top: (height - SPLASH_MARK) / 2 }, markStyle]}
          pointerEvents="none"
        >
          <Mark size={SPLASH_MARK} arrive={opening} ready={settled} />
        </Animated.View>
        {opening && open ? <WhenCalm then={fly} /> : null}

        <View
          className="flex-1 items-center justify-center"
          style={{ marginTop: insets.top + 48 }}
          testID="welcome-room"
          onLayout={(event) => {
            const { height: free } = event.nativeEvent.layout;
            setRoom((least) => Math.min(least ?? free, free));
          }}
        >
          <View className="absolute inset-x-0 bottom-0" pointerEvents="none">
            <Crowd width={width} height={Math.round(height * 0.36)} on={last && open} />
          </View>
          <Animated.View style={cardStyle} pointerEvents={last ? "none" : "auto"} testID="welcome-invite">
            <InviteCard
              width={cardWidth}
              tilt={tilt}
              turn={turn}
              lit={lit}
              front={<InviteFace width={cardWidth} name={invite.you} />}
              back={<HostNotes width={cardWidth} />}
            />
          </Animated.View>
        </View>

        <Animated.View
          className="px-5"
          style={[{ paddingBottom: Math.max(insets.bottom, 12) + 4 }, footStyle]}
          pointerEvents={open ? "auto" : "none"}
        >
          <View
            key={open ? index : "waiting"}
            accessible
            accessibilityLabel={`${card.headline.replace("\n", " ")}. ${card.body}${last ? ` ${welcome.trust}` : ""} ${common.stepOf(index + 1, COUNT)}`}
            testID={`welcome-card-${index + 1}`}
          >
            <BlurHeadline lines={card.headline.split("\n")} maxSize={Math.min(84, height * 0.095)} />
            <FadeIn delay={420}>
              <Text variant="body" className="mt-2 min-h-11 text-on-photo">
                {card.body}
              </Text>
              {last ? (
                <Text variant="meta" className="mt-1 text-on-photo/85">
                  {welcome.trust}
                </Text>
              ) : null}
            </FadeIn>
          </View>
          <Bars index={index} />
          {last ? (
            <SlideToEnter title={welcome.start} progress={slide} onEnter={onDone} testID="welcome-next" />
          ) : (
            <Button title={welcome.next} onPress={() => go(index + 1)} testID="welcome-next" className="min-h-[66px]" />
          )}
        </Animated.View>

        {last || !open ? null : (
          <View className="absolute right-2" style={{ top: insets.top }}>
            <TextButton onPhoto title={welcome.skip} onPress={onDone} testID="welcome-skip" />
          </View>
        )}
      </View>
    </GestureDetector>
  );
}

/** The back of the invite: the three things hosts tell a newcomer. */
function HostNotes({ width }: { width: number }) {
  return (
    <View className="flex-1">
      <CardBody width={width}>
        <Text variant="control" className="text-on-photo">
          {invite.back.title}
        </Text>
        <View className="gap-4">
          {invite.back.rows.map((row, i) => (
            <View key={row} className="flex-row items-center gap-3">
              <Icon icon={BACK_ICONS[i] ?? MapPin} tone="onPhoto" size="sm" />
              <Text variant="meta" className="flex-1 text-on-photo">
                {row}
              </Text>
            </View>
          ))}
        </View>
      </CardBody>
      <CardStub>
        <Text variant="label" className="text-on-photo">
          {invite.back.stub}
        </Text>
      </CardStub>
    </View>
  );
}

/** One bar per page; the open page's bar is long. */
function Bars({ index }: { index: number }) {
  return (
    <View
      className="my-4 flex-row justify-center gap-2"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="welcome-dots"
    >
      {welcome.cards.map((card, i) => (
        <Bar key={card.headline} on={i === index} />
      ))}
    </View>
  );
}

function Bar({ on }: { on: boolean }) {
  const at = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    at.set(withTiming(on ? 1 : 0, { duration: 320, easing: Easing.out(Easing.cubic) }));
  }, [on, at]);
  const style = useAnimatedStyle(() => ({ width: 6 + at.get() * 22, opacity: 0.35 + at.get() * 0.65 }));
  return <Animated.View className="h-1.5 rounded-pill bg-on-photo" style={style} />;
}

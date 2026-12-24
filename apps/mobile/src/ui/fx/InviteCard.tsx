import { Canvas, Group, LinearGradient, Path, Shader, Skia, vec } from "@shopify/react-native-skia";
import { colors } from "@turnout/design-tokens";
import type { ReactNode } from "react";
import { View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, { type SharedValue, useAnimatedStyle, useDerivedValue } from "react-native-reanimated";
import { fade, LIGHT, rgb } from "./light";
import { FOIL } from "./shaders";
import type { Tilt } from "./useTilt";

const c = colors.dark;
const DEG = 180 / Math.PI;
/** Height over width, and where the tear line crosses, from the top. */
export const CARD_RATIO = 1.42;
export const TEAR = 0.76;
const NOTCH = 12;

/** A ticket: a rounded box with a round bite out of each side at the tear line. */
function ticketPath(w: number, h: number) {
  const box = Skia.Path.RRect(Skia.RRectXY(Skia.XYWHRect(1, 1, w - 2, h - 2), 26, 26));
  const bites = Skia.PathBuilder.Make()
    .addCircle(0, h * TEAR, NOTCH)
    .addCircle(w, h * TEAR, NOTCH)
    .build();
  return Skia.Path.MakeFromOp(box, bites, 0) ?? box;
}

export interface InviteCardProps {
  width: number;
  tilt: Tilt;
  front: ReactNode;
  back?: ReactNode;
  /** Half turns: 0 shows the front, 1 the back, 2 the front again. It may stop anywhere between. */
  turn: SharedValue<number>;
  /** 0 to 1: how bright the foil is. A card that is not yet yours can be dimmer. */
  lit: SharedValue<number>;
}

/**
 * The invite: a ticket you can turn in your hand. It leans with the phone and with a drag, and a band of foil slides across it as it
 * does. The words are normal views over the drawn card, so they scale and are read out.
 */
export function InviteCard({ width, tilt, front, back, turn, lit }: InviteCardProps) {
  const height = Math.round(width * CARD_RATIO);
  const [hot, mid, deep] = LIGHT;
  const path = ticketPath(width, height);
  const light = { hot: rgb(hot), mid: rgb(mid), deep: rgb(deep), ground: rgb(c.stageRaised) };
  const uniforms = useDerivedValue(() => ({
    size: [width, height],
    tilt: [tilt.x.get() + Math.sin(turn.get() * Math.PI) * 1.2, tilt.y.get()],
    t: tilt.t.get(),
    lit: lit.get(),
    ...light,
  }));
  const lean = useAnimatedStyle(() => ({
    transform: [
      { perspective: 900 },
      { rotateX: `${tilt.y.get() * DEG}deg` },
      { rotateY: `${turn.get() * 180 + tilt.x.get() * DEG}deg` },
      { scale: 1 - Math.abs(Math.sin(turn.get() * Math.PI)) * 0.08 },
    ],
  }));
  // Which face is toward the eye. The faces are shown and hidden by this rather than by backfaceVisibility, which Android ignores
  // for drawn views.
  const facing = useDerivedValue(() => Math.cos(turn.get() * Math.PI + tilt.x.get()) >= 0);
  const frontStyle = useAnimatedStyle(() => ({ opacity: facing.get() ? 1 : 0 }));
  const backStyle = useAnimatedStyle(() => ({ opacity: facing.get() ? 0 : 1 }));
  const rim = useDerivedValue(() => vec(width * (0.5 - tilt.x.get() * 1.6), 0));
  const rimEnd = useDerivedValue(() => vec(width * (0.5 + tilt.x.get() * 1.6), height));
  return (
    <GestureDetector gesture={tilt.drag}>
      <Animated.View
        style={[{ width, height, boxShadow: `0 24px 60px ${fade(c.stage, 0.7)}`, borderRadius: 26 }, lean]}
        testID="invite-card"
      >
        {tilt.sense}
        {/* What shows until the canvas has drawn, inside the bites so it never shows after. */}
        <View
          className="absolute inset-y-1 rounded-card"
          style={{ left: NOTCH + 1, right: NOTCH + 1, backgroundImage: `linear-gradient(180deg, ${c.stageRaised}, ${deep} 62%, ${mid})` }}
        />
        <Canvas style={{ position: "absolute", width, height }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Group clip={path}>
            <Path path={path}>
              <Shader source={FOIL} uniforms={uniforms} />
            </Path>
            {Array.from({ length: Math.floor((width - NOTCH * 2) / 11) }, (_, i) => NOTCH + 8 + i * 11).map((x) => (
              <Path key={x} path={`M${x} ${height * TEAR} h5`} style="stroke" strokeWidth={1.5} color={fade(c.onPhoto, 0.35)} />
            ))}
          </Group>
          <Path path={path} style="stroke" strokeWidth={1.4}>
            <LinearGradient
              start={rim}
              end={rimEnd}
              colors={[fade(hot, 0.95), fade(c.onPhoto, 0.16), fade(c.onPhoto, 0.1), fade(mid, 0.8)]}
            />
          </Path>
        </Canvas>
        <Animated.View className="absolute inset-0" style={frontStyle}>
          <Face height={height}>{front}</Face>
        </Animated.View>
        {back ? (
          <Animated.View className="absolute inset-0" style={[{ transform: [{ scaleX: -1 }] }, backStyle]}>
            <Face height={height}>{back}</Face>
          </Animated.View>
        ) : null}
      </Animated.View>
    </GestureDetector>
  );
}

function Face({ height, children }: { height: number; children: ReactNode }) {
  return (
    <View className="px-5" style={{ height }}>
      {children}
    </View>
  );
}

/** The part of a face above the tear line, and the stub under it. */
export function CardBody({ width, children }: { width: number; children: ReactNode }) {
  return (
    <View className="justify-between pb-4 pt-5" style={{ height: width * CARD_RATIO * TEAR }}>
      {children}
    </View>
  );
}
export function CardStub({ children }: { children: ReactNode }) {
  return <View className="flex-1 flex-row items-center justify-between">{children}</View>;
}

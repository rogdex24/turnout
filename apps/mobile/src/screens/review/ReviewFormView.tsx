import { NEWCOMER_FRIENDLY, REVIEW_BODY_MAX } from "@turnout/contract/app/reviews";
import { colors, motion, sizes, springs } from "@turnout/design-tokens";
import { CalendarX, Info, Star } from "phosphor-react-native";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Animated as RNAnimated, ScrollView, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming } from "react-native-reanimated";
import { review } from "@/copy/review";
import type { ReviewForm, ReviewProblem } from "@/model/reviewForm";
import { BackBar } from "@/ui/BackBar";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { Burst } from "@/ui/fx/Burst";
import { DotsToTick } from "@/ui/fx/DotsToTick";
import { fade, LIGHT } from "@/ui/fx/light";
import { Ripple } from "@/ui/fx/Ripple";
import { EDGE } from "@/ui/IconWell";
import { moments } from "@/ui/moments";
import { Enter, Swap, useCelebrate } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { Chip } from "@/ui/primitives/Chip";
import { Field } from "@/ui/primitives/Field";
import { Note } from "@/ui/primitives/Note";
import { Press } from "@/ui/primitives/press";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { SkeletonRow } from "@/ui/SkeletonRow";
import { useColors } from "@/ui/theme";
import { ReviewActionView } from "./ReviewAction";

const copy = review.form;

/** Why the form is not offered, when there is nothing the member can do about it. */
export type ReviewBlock = "notEnded" | "closed" | "removed";

export type ReviewFormState =
  | { kind: "loading" }
  | { kind: "error"; error: NonNullable<ErrorStateProps["kind"]>; retrying?: boolean; onRetry: () => void }
  | { kind: "gone" }
  | { kind: "iWent"; saving: boolean; failed: boolean; onIWent: () => void }
  | { kind: "blocked"; reason: ReviewBlock }
  | { kind: "form"; form: ReviewForm; editing: boolean; saving: boolean; problem: ReviewProblem | "missing" | null }
  | { kind: "posted" };

export interface ReviewFormViewProps {
  state: ReviewFormState;
  onChange: (form: ReviewForm) => void;
  onSubmit: () => void;
  onBack: () => void;
  onSeeEvents: () => void;
}

const PROBLEM: Record<ReviewProblem | "missing", string> = {
  missing: copy.missing,
  notAttended: copy.notAttended,
  closed: copy.closed,
  gone: copy.goneBody,
  failed: copy.failed,
};

const BLOCK: Record<ReviewBlock, string> = {
  notEnded: copy.notEnded,
  closed: copy.closed,
  removed: copy.removed,
};

function Question({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View className="gap-2" accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text variant="control" className="font-semibold">
        {label}
      </Text>
      <View className="flex-row flex-wrap gap-2">{children}</View>
    </View>
  );
}

const STARS = [1, 2, 3, 4, 5] as const;
const STAR = 38;
/** Each star after the last lit one waits this much longer. */
const STAR_MS = 85;

/** The rating. The stars up to the chosen one light one after another, and the glow behind them grows with the rating. */
function Stars({ value, onChange }: { value: number | null; onChange: (rating: number) => void }) {
  const rating = value ?? 0;
  const [seen, setSeen] = useState({ rating, from: rating });
  if (seen.rating !== rating) setSeen({ rating, from: seen.rating });
  const [, mid] = LIGHT;
  const glow = useSharedValue(rating / STARS.length);
  useEffect(() => {
    glow.set(withSpring(rating / STARS.length, springs.reveal));
  }, [glow, rating]);
  const light = useAnimatedStyle(() => ({
    opacity: Math.min(1, glow.get() * 3),
    transform: [{ scaleX: 0.25 + 0.75 * glow.get() }, { scaleY: 0.45 + 0.55 * glow.get() }],
  }));
  return (
    <Question label={copy.rating}>
      <Animated.View
        className="absolute left-0"
        pointerEvents="none"
        style={[
          {
            // Its middle is the middle of the stars.
            top: (sizes.hitMin + 8 - 130) / 2,
            width: 340,
            height: 130,
            transformOrigin: "20px 50%",
            backgroundImage: `radial-gradient(ellipse closest-side, ${fade(mid, 0.3)}, ${fade(mid, 0.16)} 45%, ${fade(mid, 0)})`,
          },
          light,
        ]}
      />
      {STARS.map((n) => (
        <Press
          effect="scaleSmall"
          key={n}
          accessibilityRole="radio"
          accessibilityLabel={copy.ratingLabel(n)}
          accessibilityState={{ checked: value === n }}
          onPress={() => {
            moments.selection();
            onChange(n);
          }}
          className="items-center justify-center"
          style={{ minWidth: sizes.hitMin + 8, minHeight: sizes.hitMin + 8 }}
          testID={`review-star-${n}`}
        >
          <LitStar on={n <= rating} wait={Math.max(0, n - seen.from - 1) * STAR_MS} />
        </Press>
      ))}
    </Question>
  );
}

/** One star: an outline, and the lit one that springs up over it after `wait`. */
function LitStar({ on, wait }: { on: boolean; wait: number }) {
  const colors = useColors();
  const still = useReducedMotion();
  const [hot, mid] = LIGHT;
  const lit = useSharedValue(on ? 1 : 0);
  const was = useRef(on);
  useEffect(() => {
    if (was.current === on) return;
    was.current = on;
    if (!on) lit.set(withTiming(0, { duration: motion.swapMs }));
    else lit.set(withDelay(wait, withSpring(1, { damping: 14, stiffness: 260 })));
  }, [on, wait, lit]);
  const style = useAnimatedStyle(() => {
    const at = lit.get();
    if (still) return { opacity: at };
    return { opacity: Math.min(1, at * 3), transform: [{ scale: 0.2 + 0.8 * at }] };
  });
  const flash = useAnimatedStyle(() => ({ opacity: Math.min(1, lit.get()) * 0.9, transform: [{ scale: 0.4 + 0.6 * lit.get() }] }));
  return (
    <View className="items-center justify-center" style={{ width: STAR, height: STAR }}>
      <Star size={STAR} color={colors.muted} />
      <Animated.View
        className="absolute -inset-3"
        style={[{ backgroundImage: `radial-gradient(circle closest-side, ${fade(mid, 0.4)}, ${fade(mid, 0)})` }, flash]}
      />
      <Animated.View className="absolute inset-0" style={style} testID={on ? "star-on" : undefined}>
        <Star size={STAR} color={hot} weight="fill" />
      </Animated.View>
    </View>
  );
}

function YesNo({ label, value, onChange }: { label: string; value: boolean | null; onChange: (answer: boolean) => void }) {
  return (
    <Question label={label}>
      <Chip label={copy.yes} selected={value === true} onPress={() => onChange(true)} />
      <Chip label={copy.no} selected={value === false} onPress={() => onChange(false)} />
    </Question>
  );
}

const DISC = 112;

/** The thanks after a post: the button's dots go on in a raised disc, meet and draw a tick, with the `celebrate` motion and its haptic, once. */
function Posted({ onBack }: { onBack: () => void }) {
  const { style, celebrate } = useCelebrate();
  const [done, setDone] = useState(false);
  const play = useEffectEvent(() => {
    setDone(true);
    celebrate(moments.reviewPosted);
  });
  useEffect(() => {
    const timer = setTimeout(play, 420);
    return () => clearTimeout(timer);
  }, []);
  const [, mid] = LIGHT;
  return (
    <View className="flex-1 items-center justify-center gap-5 px-6" testID="review-posted">
      <View
        className="absolute h-96 w-96"
        pointerEvents="none"
        style={{ backgroundImage: `radial-gradient(circle closest-side, ${fade(mid, 0.34)}, ${fade(mid, 0.1)} 55%, ${fade(mid, 0)})` }}
      />
      <RNAnimated.View style={style}>
        <Burst on={done}>
          <View
            className="items-center justify-center rounded-pill bg-surface-raised"
            style={{ width: DISC, height: DISC, boxShadow: EDGE }}
          >
            <View style={{ transform: [{ scale: 2 }] }}>
              <DotsToTick done={done} color={colors.dark.onPhoto} />
            </View>
          </View>
        </Burst>
      </RNAnimated.View>
      <Text variant="title-large" className="text-center" accessibilityLiveRegion="polite">
        {copy.posted}
      </Text>
      <Button variant="secondary" title={copy.back} onPress={onBack} />
    </View>
  );
}

function Form({
  state,
  onChange,
  onSubmit,
}: { state: Extract<ReviewFormState, { kind: "form" }> } & Pick<ReviewFormViewProps, "onChange" | "onSubmit">) {
  const { form } = state;
  return (
    <Enter className="gap-6 px-5 pb-6">
      <Text variant="body" className="text-muted">
        {review.action.prompt}
      </Text>
      <Stars value={form.rating} onChange={(rating) => onChange({ ...form, rating })} />
      <Question label={copy.newcomerFriendly}>
        {NEWCOMER_FRIENDLY.map((answer) => (
          <Chip
            key={answer}
            label={copy.newcomerOptions[answer]}
            selected={form.newcomerFriendly === answer}
            onPress={() => onChange({ ...form, newcomerFriendly: answer })}
          />
        ))}
      </Question>
      <YesNo label={copy.wasWelcomed} value={form.wasWelcomed} onChange={(wasWelcomed) => onChange({ ...form, wasWelcomed })} />
      <YesNo label={copy.wouldReturn} value={form.wouldReturn} onChange={(wouldReturn) => onChange({ ...form, wouldReturn })} />
      <Field
        label={copy.body}
        help={copy.bodyHint}
        value={form.body}
        onChangeText={(body) => onChange({ ...form, body })}
        multiline
        maxLength={REVIEW_BODY_MAX}
        testID="review-body"
      />
      <Swap on={state.problem ?? "none"}>
        {state.problem ? (
          <Note icon={Info} live>
            {PROBLEM[state.problem]}
          </Note>
        ) : null}
      </Swap>
      <Button title={state.editing ? copy.saveEdit : copy.save} loading={state.saving} onPress={onSubmit} testID="review-submit" />
    </Enter>
  );
}

/** The review form, B6.2: a rating, the three newcomer questions and one optional line. Each state the reviews answer can put it in. */
export function ReviewFormView({ state, onChange, onSubmit, onBack, onSeeEvents }: ReviewFormViewProps) {
  return (
    <SafeAreaView className="flex-1 bg-bg" testID="review-form">
      <BackBar onBack={onBack} title={copy.title} />
      {/* The form stays out of the Swap: it has its own Enter, and nothing may draw it again while the person types. */}
      <Swap on={state.kind} className="flex-1">
        {state.kind === "form" ? null : (
          <>
            {state.kind === "loading" ? (
              <View accessibilityLabel={copy.loading} className="px-5">
                <SkeletonRow />
                <SkeletonRow />
              </View>
            ) : null}
            {state.kind === "error" ? <ErrorState kind={state.error} retrying={state.retrying} onRetry={state.onRetry} /> : null}
            {state.kind === "gone" ? (
              <EmptyState
                icon={CalendarX}
                title={copy.gone}
                body={copy.goneBody}
                action={{ title: copy.seeEvents, onPress: onSeeEvents }}
              />
            ) : null}
            {state.kind === "iWent" ? (
              <View className="px-5">
                <ReviewActionView action="iWent" saving={state.saving} failed={state.failed} onIWent={state.onIWent} />
              </View>
            ) : null}
            {state.kind === "blocked" ? (
              <View className="px-5">
                <Note icon={Info}>{BLOCK[state.reason]}</Note>
              </View>
            ) : null}
            {state.kind === "posted" ? <Posted onBack={onBack} /> : null}
          </>
        )}
      </Swap>
      {state.kind === "form" ? (
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} className="flex-1">
          <ScrollView keyboardShouldPersistTaps="handled">
            <Form state={state} onChange={onChange} onSubmit={onSubmit} />
          </ScrollView>
        </KeyboardAvoidingView>
      ) : null}
      {state.kind === "posted" ? <Ripple /> : null}
    </SafeAreaView>
  );
}

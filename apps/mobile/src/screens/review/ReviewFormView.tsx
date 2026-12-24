import { NEWCOMER_FRIENDLY, REVIEW_BODY_MAX } from "@turnout/contract/app/reviews";
import { sizes } from "@turnout/design-tokens";
import { CalendarX, CheckCircle, Info, Star } from "phosphor-react-native";
import { type ReactNode, useEffect, useEffectEvent } from "react";
import { Animated, KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { review } from "@/copy/review";
import type { ReviewForm, ReviewProblem } from "@/model/reviewForm";
import { BackBar } from "@/ui/BackBar";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { moments } from "@/ui/moments";
import { Enter, useCelebrate } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { Chip } from "@/ui/primitives/Chip";
import { Field } from "@/ui/primitives/Field";
import { Icon } from "@/ui/primitives/Icon";
import { Note } from "@/ui/primitives/Note";
import { dimOnPress } from "@/ui/primitives/press";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { SkeletonRow } from "@/ui/SkeletonRow";
import { ReviewActionView } from "./ReviewAction";

const copy = review.form;

/** Why the form is not offered, when there is nothing the member can do about it. */
export type ReviewBlock = "notEnded" | "closed" | "removed";

export type ReviewFormState =
  | { kind: "loading" }
  | { kind: "error"; error: NonNullable<ErrorStateProps["kind"]>; onRetry: () => void }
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

function Stars({ value, onChange }: { value: number | null; onChange: (rating: number) => void }) {
  return (
    <Question label={copy.rating}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable
          key={n}
          accessibilityRole="radio"
          accessibilityLabel={copy.ratingLabel(n)}
          accessibilityState={{ checked: value === n }}
          onPress={() => onChange(n)}
          className="items-center justify-center"
          style={(state) => [{ minWidth: sizes.hitMin, minHeight: sizes.hitMin }, dimOnPress(state)]}
          testID={`review-star-${n}`}
        >
          <Icon
            icon={Star}
            tone={value !== null && n <= value ? "ink" : "muted"}
            weight={value !== null && n <= value ? "fill" : "regular"}
          />
        </Pressable>
      ))}
    </Question>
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

/** The thanks after a post: a check that pops with the `celebrate` motion and its haptic, once. */
function Posted({ onBack }: { onBack: () => void }) {
  const { style, celebrate } = useCelebrate();
  const play = useEffectEvent(() => celebrate(moments.reviewPosted));
  useEffect(() => play(), []);
  return (
    <View className="flex-1 items-center justify-center gap-4 px-6" testID="review-posted">
      <Animated.View style={style}>
        <Icon icon={CheckCircle} weight="fill" />
      </Animated.View>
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
      {state.problem ? (
        <Note icon={Info} live>
          {PROBLEM[state.problem]}
        </Note>
      ) : null}
      <Button title={state.editing ? copy.saveEdit : copy.save} loading={state.saving} onPress={onSubmit} testID="review-submit" />
    </Enter>
  );
}

/** The review form, B6.2: a rating, the three newcomer questions and one optional line. Each state the reviews answer can put it in. */
export function ReviewFormView({ state, onChange, onSubmit, onBack, onSeeEvents }: ReviewFormViewProps) {
  return (
    <SafeAreaView className="flex-1 bg-bg" testID="review-form">
      <BackBar onBack={onBack} title={copy.title} />
      {state.kind === "loading" ? (
        <View accessibilityLabel={copy.loading} className="px-5">
          <SkeletonRow />
          <SkeletonRow />
        </View>
      ) : null}
      {state.kind === "error" ? <ErrorState kind={state.error} onRetry={state.onRetry} /> : null}
      {state.kind === "gone" ? (
        <EmptyState icon={CalendarX} title={copy.gone} body={copy.goneBody} action={{ title: copy.seeEvents, onPress: onSeeEvents }} />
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
      {state.kind === "form" ? (
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} className="flex-1">
          <ScrollView keyboardShouldPersistTaps="handled">
            <Form state={state} onChange={onChange} onSubmit={onSubmit} />
          </ScrollView>
        </KeyboardAvoidingView>
      ) : null}
      {state.kind === "posted" ? <Posted onBack={onBack} /> : null}
    </SafeAreaView>
  );
}

import { CalendarX, Info } from "phosphor-react-native";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { rsvp } from "@/copy/rsvp";
import { BackBar } from "@/ui/BackBar";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { Enter } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { Field } from "@/ui/primitives/Field";
import { Note } from "@/ui/primitives/Note";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { SkeletonRow } from "@/ui/SkeletonRow";

const copy = rsvp.form;

export interface RsvpFormFields {
  title: string;
  when: string;
  host: string | null;
  /** What the host would get, from the member's own account. */
  firstName: string | null;
  phoneLast4: string;
  instagram: string;
  /** The answer on its way: which of the two buttons waits. */
  saving: "share" | "dontShare" | null;
  problem: "badHandle" | "failed" | null;
}

export type RsvpFormState =
  | { kind: "loading" }
  | { kind: "error"; error: NonNullable<ErrorStateProps["kind"]>; onRetry: () => void }
  | { kind: "gone" }
  | { kind: "closed" }
  | ({ kind: "form" } & RsvpFormFields);

export interface RsvpFormViewProps {
  state: RsvpFormState;
  onInstagram: (value: string) => void;
  onAnswer: (share: boolean) => void;
  onBack: () => void;
  onSeeEvents: () => void;
}

function Form({ form, onInstagram, onAnswer }: { form: RsvpFormFields } & Pick<RsvpFormViewProps, "onInstagram" | "onAnswer">) {
  return (
    <Enter className="gap-5 px-5 pb-6">
      <View>
        <Text variant="title">{form.title}</Text>
        <Text variant="meta" className="text-muted">
          {form.when}
        </Text>
      </View>
      <View className="gap-1">
        <Text variant="title" accessibilityRole="header">
          {copy.question(form.host)}
        </Text>
        <Text variant="body" className="text-muted">
          {copy.why(form.host)}
        </Text>
      </View>
      <View className="gap-1 rounded-card bg-surface-raised p-4" testID="rsvp-details">
        {form.firstName ? <Text variant="body">{form.firstName}</Text> : null}
        <Text variant="body" tabular>
          {copy.number(form.phoneLast4)}
        </Text>
      </View>
      <Field
        label={copy.instagram}
        help={copy.instagramHelp}
        error={form.problem === "badHandle" ? copy.badHandle : null}
        value={form.instagram}
        onChangeText={onInstagram}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        maxLength={300}
        testID="rsvp-instagram"
      />
      {form.problem === "failed" ? (
        <Note icon={Info} live>
          {rsvp.failed}
        </Note>
      ) : null}
      <View className="gap-2.5">
        <Button
          title={copy.share}
          loading={form.saving === "share"}
          disabled={form.saving === "dontShare"}
          onPress={() => onAnswer(true)}
          testID="rsvp-share"
        />
        <Button
          variant="secondary"
          title={copy.dontShare}
          loading={form.saving === "dontShare"}
          disabled={form.saving === "share"}
          onPress={() => onAnswer(false)}
          testID="rsvp-dont-share"
        />
      </View>
      <Text variant="meta" className="text-muted">
        {copy.either}
      </Text>
    </Enter>
  );
}

/** "I'm coming": whether this event's host may have the member's details. Both answers put them on the list. */
export function RsvpFormView({ state, onInstagram, onAnswer, onBack, onSeeEvents }: RsvpFormViewProps) {
  return (
    <SafeAreaView className="flex-1 bg-bg" testID="rsvp-form">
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
      {state.kind === "closed" ? (
        <View className="px-5">
          <Note icon={Info}>{copy.closed}</Note>
        </View>
      ) : null}
      {state.kind === "form" ? (
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} className="flex-1">
          <ScrollView keyboardShouldPersistTaps="handled">
            <Form form={state} onInstagram={onInstagram} onAnswer={onAnswer} />
          </ScrollView>
        </KeyboardAvoidingView>
      ) : null}
    </SafeAreaView>
  );
}

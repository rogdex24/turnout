import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { profile } from "@/copy/profile";
import type { ProfileDraft } from "@/model/profileForm";
import { BackBar } from "@/ui/BackBar";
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

/** The profile form, shared by onboarding and Settings: the first name and a docked Save. */
export function ProfileView({ draft, errors = {}, saving = false, saved = false, onBack, onFirstName, onSave }: ProfileViewProps) {
  return (
    <SafeAreaView className="flex-1 bg-bg" edges={["top", "bottom"]} testID="profile">
      {onBack ? <BackBar onBack={onBack} /> : null}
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
        </ScrollView>

        <View className="px-4 pb-3">
          {errors.form ? (
            <Text variant="meta" className="mb-3 text-center" accessibilityLiveRegion="polite" testID="form-error">
              {errors.form}
            </Text>
          ) : saved ? (
            <Text variant="meta" className="mb-3 text-center text-muted" accessibilityLiveRegion="polite" testID="saved">
              {profile.saved}
            </Text>
          ) : null}
          <Button title={profile.save} onPress={onSave} loading={saving} testID="save" />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

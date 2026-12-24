import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { runSave, SaveError } from "@/api/saveProfile";
import { profile } from "@/copy/profile";
import { draftFromMe, hasProblems, type ProfileDraft, type SaveStep, saveSteps, validateDraft } from "@/model/profileForm";
import { useDeps } from "@/providers/AppProviders";
import { useApi, useMe } from "@/providers/hooks";
import { useScene } from "@/ui/fx/Stage";
import { problemsToErrors, saveErrorToErrors } from "./messages";
import { type ProfileErrors, ProfileView } from "./ProfileView";

export interface ProfileScreenProps {
  /** Settings passes a way back; the onboarding step has none. */
  onBack?: () => void;
}

/**
 * The profile form on the real account. Save checks the name, then sends it when the account does not hold it yet; the cached `me`
 * is updated, so the router leaves onboarding by itself. A refusal from the server shows next to the field.
 */
export function ProfileScreen({ onBack }: ProfileScreenProps) {
  const api = useApi();
  const { queryClient } = useDeps();
  const me = useMe().data;
  const [draft, setDraft] = useState<ProfileDraft>(() => draftFromMe(me));
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [saved, setSaved] = useState(false);

  // On the stage the light stands behind the card, above the words.
  useScene({ level: 0.38, x: 0.5, y: 0.1 });

  const save = useMutation({
    mutationFn: (steps: SaveStep[]) => runSave({ api, queryClient }, steps),
    onMutate: () => {
      setErrors({});
      setSaved(false);
    },
    onSuccess: () => setSaved(true),
    onError: (error) => setErrors(error instanceof SaveError ? saveErrorToErrors(error) : { form: profile.errors.server }),
  });

  const submit = () => {
    const problems = validateDraft(draft);
    if (hasProblems(problems)) {
      setErrors(problemsToErrors(problems));
      return;
    }
    const steps = saveSteps(draft, me);
    if (steps.length === 0) {
      setErrors({});
      setSaved(true);
      return;
    }
    save.mutate(steps);
  };

  return (
    <ProfileView
      draft={draft}
      errors={errors}
      saving={save.isPending}
      saved={saved}
      onBack={onBack}
      onFirstName={(firstName) => {
        setDraft({ firstName });
        setSaved(false);
        setErrors(({ firstName: _gone, ...rest }) => rest);
      }}
      onSave={submit}
    />
  );
}

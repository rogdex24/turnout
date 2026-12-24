import { createContext, type ReactNode, use, useEffect, useState } from "react";
import { useDeps } from "@/providers/AppProviders";
import { EMPTY_PHONE, type PhoneDraft, readPhone } from "./phone";
import { type Challenge, forgetChallenge, loadChallenge, saveChallenge } from "./savedChallenge";

export type { Challenge } from "./savedChallenge";

interface SignInFlow {
  /** The country and what is typed in the phone field, kept so Change number comes back to them. */
  draft: PhoneDraft;
  setDraft: (draft: PhoneDraft) => void;
  challenge: Challenge | null;
  /** A code was sent: hold it and save it, so it survives the app being closed while the person is in WhatsApp. */
  begin: (challenge: Challenge) => void;
  /** The saved challenge is done with (signed in, or the number is being changed). */
  forget: () => void;
  /** A challenge came back from the last run and the code screen has not been opened for it yet. */
  resume: boolean;
  resumed: () => void;
}

const FlowContext = createContext<SignInFlow | null>(null);

/** Holds the phone screen's draft and the code that was sent, for the two sign-in screens. Mounted around the onboarding stack. */
export function SignInFlowProvider({
  children,
  initial,
}: {
  children: ReactNode;
  /** Start with a code already sent (stories and tests). */
  initial?: { draft?: PhoneDraft; challenge?: Challenge };
}) {
  const { secure } = useDeps();
  const [draft, setDraft] = useState(initial?.draft ?? EMPTY_PHONE);
  const [challenge, setChallenge] = useState<Challenge | null>(initial?.challenge ?? null);
  const [resume, setResume] = useState(false);
  const seeded = initial?.challenge !== undefined;

  useEffect(() => {
    if (seeded) return undefined;
    let live = true;
    void loadChallenge(secure, Date.now())
      .catch(() => null)
      .then((saved) => {
        if (!live || saved === null) return;
        setChallenge((current) => current ?? saved);
        setDraft((current) => (current.text === "" ? readPhone(saved.phone, current.country) : current));
        setResume(true);
      });
    return () => {
      live = false;
    };
  }, [secure, seeded]);

  const flow: SignInFlow = {
    draft,
    setDraft,
    challenge,
    begin(next) {
      setChallenge(next);
      setResume(false);
      void saveChallenge(secure, next).catch(() => undefined);
    },
    forget() {
      setResume(false);
      void forgetChallenge(secure).catch(() => undefined);
    },
    resume,
    resumed: () => setResume(false),
  };
  return <FlowContext value={flow}>{children}</FlowContext>;
}

export function useSignInFlow(): SignInFlow {
  const flow = use(FlowContext);
  if (flow === null) throw new Error("useSignInFlow needs a SignInFlowProvider");
  return flow;
}

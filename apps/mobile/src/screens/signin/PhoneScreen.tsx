import { useIsFocused } from "expo-router";
import { useRef, useState } from "react";
import { signin } from "@/copy/signin";
import { useDeps } from "@/providers/AppProviders";
import { useScene } from "@/ui/fx/Stage";
import { moments } from "@/ui/moments";
import { sendFailureText } from "./messages";
import { PhoneView } from "./PhoneView";
import { dialCode, type PhoneDraft, phoneNumber, phoneProblem, phoneProgress, readPhone } from "./phone";
import { useSignInFlow } from "./SignInFlow";
import { useSendCode } from "./useSendCode";

/** The tick on the button is drawn before the step gives way. */
const TICK_MS = 420;

/** The phone step: checks the number, asks for the code, then moves to the code screen. */
export function PhoneScreen({ onSent }: { onSent: () => void }) {
  const { draft, setDraft } = useSignInFlow();
  const { whatsappOtp } = useDeps();
  const sendCode = useSendCode();
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  // Back from the code step the button offers to send again.
  const focused = useIsFocused();
  if (sent && !focused) setSent(false);
  // The keyboard's Done and Send code can land in the same render; state would not stop the second, a ref does.
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [wrong, setWrong] = useState(0);
  const phone = phoneNumber(draft);
  // The light stands under the field, where no text is. It crosses the page and grows as the number fills in.
  const progress = phoneProgress(draft);
  useScene({ level: phone ? 0.5 : 0.26 + progress * 0.14, x: 0.12 + progress * 0.62, y: 0.68 });

  const refuse = (line: string) => {
    setError(line);
    setWrong((n) => n + 1);
    moments.error();
  };
  const change = (next: PhoneDraft) => {
    if (inFlight.current) return;
    setError(null);
    setDraft(next);
  };

  const send = async () => {
    if (inFlight.current) return;
    if (phone === null) {
      const { empty, short, wrong: notOne } = signin.phone.errors;
      const dial = dialCode(draft.country);
      refuse({ empty, short: short(dial), wrong: notOne(dial) }[phoneProblem(draft)]);
      return;
    }
    setError(null);
    inFlight.current = true;
    setSending(true);
    const result = await sendCode(phone);
    setSending(false);
    if (result.ok) {
      setSent(true);
      setTimeout(() => {
        inFlight.current = false;
        onSent();
      }, TICK_MS);
      return;
    }
    inFlight.current = false;
    if (result.failure.kind === "bad_phone") refuse(sendFailureText(result.failure));
    else setError(sendFailureText(result.failure));
  };

  return (
    <PhoneView
      value={draft}
      onChangeText={(text) => change(readPhone(text, draft.country))}
      onCountry={(country) => change(readPhone(draft.text.replace("+", ""), country))}
      onSend={send}
      complete={phone !== null}
      sending={sending}
      sent={sent}
      error={error}
      wrong={wrong}
      noWhatsApp={whatsappOtp.isInstalled() === false}
    />
  );
}

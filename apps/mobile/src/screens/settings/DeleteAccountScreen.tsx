import type { DeleteCodeResponse } from "@turnout/contract/app/me";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { BackHandler } from "react-native";
import { otpDeliveryStatus } from "@/api/auth";
import { deleteAccount as deleteAccountCall, requestDeleteCode } from "@/api/me";
import { endAfterDeletion } from "@/api/signOut";
import { deleteAccount } from "@/copy/deleteAccount";
import { isApiError } from "@/model/apiError";
import {
  deliveryOutcome,
  OTP,
  pollRemainingMs,
  resendAt,
  type SendFailure,
  sendFailure,
  type VerifyFailure,
  verifyFailure,
} from "@/model/otpFlow";
import { useDeps } from "@/providers/AppProviders";
import { useApi, useMe } from "@/providers/hooks";
import { useNow } from "@/providers/useNow";
import { moments } from "@/ui/moments";
import { DeleteAccountView, type DeleteStep } from "./DeleteAccountView";

const text = deleteAccount.errors;

/** What a failed send or a refused code says. Every refusal reads as a fault on our side: this flow never says why a number was turned away. */
export function deleteFailureText(failure: SendFailure | VerifyFailure): string {
  switch (failure.kind) {
    case "offline":
      return text.offline;
    case "wait":
      return text.limit;
    case "could_not_send":
      return text.cantSend;
    case "wrong_code":
      return text.wrong(failure.triesLeft);
    case "too_many_tries":
      return text.tooManyTries;
    default:
      return text.server;
  }
}

/**
 * The deletion flow. Explain and confirm change nothing; "Send code to delete" asks the server for a code on WhatsApp; the right code
 * deletes the account (`DELETE /me`, 204), and then this phone forgets everything, the welcome cards too, so the app starts at Welcome.
 * A code that is wrong leaves the account as it was.
 */
export function DeleteAccountScreen({ onBack }: { onBack: () => void }) {
  const api = useApi();
  const { session, wipe } = useDeps();
  const me = useMe().data;
  const tick = useNow();

  const [step, setStep] = useState<DeleteStep>("explain");
  const [challenge, setChallenge] = useState<DeleteCodeResponse | null>(null);
  const [code, setCode] = useState("");
  // The last code the server refused and what was said about it. It stays on screen, and is not sent again.
  const [refusal, setRefusal] = useState<{ code: string; line: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [wrongTries, setWrongTries] = useState(0);
  // When a new code may be asked for: 30 seconds after a send, later after a limit, at once when WhatsApp could not deliver it.
  const [resendOpensAt, setResendOpensAt] = useState(0);
  // A ref, not state: typing and autofill can hand over the code twice before a render, and only one DELETE may go.
  const checking = useRef(false);

  const sendCode = async () => {
    if (sending) return;
    setSending(true);
    setMessage(null);
    try {
      const sent = await requestDeleteCode(api);
      setChallenge(sent);
      setResendOpensAt(resendAt(Date.now()));
      setCode("");
      setRefusal(null);
      setWrongTries(0);
      setStep("code");
    } catch (error) {
      const failure = sendFailure(error);
      if (failure.kind === "wait") setResendOpensAt(Date.now() + failure.seconds * 1000);
      setMessage(deleteFailureText(failure));
    } finally {
      setSending(false);
    }
  };

  const submit = async (digits: string) => {
    if (checking.current || challenge === null || digits.length !== OTP.codeLength) return;
    checking.current = true;
    setDeleting(true);
    setMessage(null);
    try {
      await deleteAccountCall(api, { challengeId: challenge.challengeId, code: digits });
    } catch (error) {
      const wrong = isApiError(error) && error.code === "invalid_code";
      const tries = wrong ? wrongTries + 1 : wrongTries;
      setWrongTries(tries);
      const line = deleteFailureText(verifyFailure(error, tries));
      setMessage(line);
      if (wrong) {
        setRefusal({ code: digits, line });
        moments.error();
      } else setCode("");
      setDeleting(false);
      checking.current = false;
      return;
    }
    // The account is gone, so every token is dead already. Forgetting on this phone can still fail (a keychain fault). Then the screen
    // stays up with the server message, and the next request signs the phone out, because the server refuses the old tokens.
    try {
      await endAfterDeletion(session, wipe);
    } catch {
      setMessage(text.server);
      setCode("");
      setDeleting(false);
      checking.current = false;
    }
  };

  const pollDelivery = useEffectEvent((id: string) => otpDeliveryStatus(api, id));
  const challengeId = challenge?.challengeId ?? null;
  // As on sign-in: ask about the code every 3 seconds for 2 minutes, so a code WhatsApp could not deliver can be sent again at once.
  useEffect(() => {
    if (challengeId === null) return undefined;
    const startedAt = Date.now();
    let inFlight = false;
    let stopped = false;
    const timer = setInterval(async () => {
      if (inFlight || stopped) return;
      if (pollRemainingMs(startedAt, Date.now()) === 0) {
        clearInterval(timer);
        return;
      }
      inFlight = true;
      try {
        const status = await pollDelivery(challengeId);
        const outcome = status === null ? "waiting" : deliveryOutcome(status);
        if (stopped || outcome === "waiting") return;
        clearInterval(timer);
        if (outcome === "done") return;
        setMessage(deleteAccount.code.notDelivered);
        setResendOpensAt(0);
      } catch {
        // Offline or a hiccup: the next tick asks again.
      } finally {
        inFlight = false;
      }
    }, OTP.pollEveryMs);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [challengeId]);

  const back = () => {
    if (deleting || sending) return;
    if (step === "code") setStep("confirm");
    else if (step === "confirm") setStep("explain");
    else onBack();
  };

  // Android Back steps back through the flow like the on-screen back, instead of leaving it from the code step. From the first step
  // the navigator handles it and closes the screen.
  const onHardwareBack = useEffectEvent(() => {
    back();
    return true;
  });
  const inner = step !== "explain";
  useEffect(() => {
    if (!inner) return undefined;
    const subscription = BackHandler.addEventListener("hardwareBackPress", onHardwareBack);
    return () => subscription.remove();
  }, [inner]);

  return (
    <DeleteAccountView
      step={step}
      last4={me?.phoneLast4 ?? ""}
      code={code}
      onCodeChange={(digits) => {
        if (checking.current) return;
        setCode(digits);
        const again = digits === refusal?.code;
        setMessage(again ? refusal.line : null);
        if (!again) void submit(digits);
      }}
      refused={code !== "" && code === refusal?.code}
      sending={sending}
      deleting={deleting}
      message={message}
      onContinue={() => setStep("confirm")}
      onSend={() => void sendCode()}
      onSendAgain={() => void sendCode()}
      resendInSeconds={Math.max(0, Math.ceil((resendOpensAt - tick) / 1000))}
      onKeep={onBack}
      onBack={back}
    />
  );
}

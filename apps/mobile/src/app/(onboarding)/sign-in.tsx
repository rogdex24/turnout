// Board: B2.1
import { router } from "expo-router";
import { useEffect } from "react";
import { PhoneScreen } from "@/screens/signin/PhoneScreen";
import { useSignInFlow } from "@/screens/signin/SignInFlow";
import { useLeave } from "@/ui/fx/useStepFade";

export default function SignIn() {
  const { resume, resumed } = useSignInFlow();
  const leave = useLeave();
  // The app was closed while a code was on its way (Android can do that while WhatsApp is open): go back to the code screen for it.
  useEffect(() => {
    if (!resume) return;
    resumed();
    router.push("/code");
  }, [resume, resumed]);
  return <PhoneScreen onSent={() => leave(() => router.push("/code"))} />;
}

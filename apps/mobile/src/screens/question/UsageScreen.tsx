import { ChartBar } from "phosphor-react-native";
import { telemetry } from "@/analytics";
import { question } from "@/copy/question";
import { useDeps } from "@/providers/AppProviders";
import { QuestionView } from "./QuestionView";

/** Asks once whether to share usage data. The answer is the same choice as the switch on the You tab, and the router moves on by itself. */
export function UsageScreen() {
  const { prefs, localFlags } = useDeps();
  const answer = (share: boolean) => {
    telemetry(prefs).setConsent(share);
    localFlags.refresh();
  };
  return <QuestionView icon={ChartBar} copy={question.usage} onYes={() => answer(true)} onNo={() => answer(false)} testID="usage" />;
}

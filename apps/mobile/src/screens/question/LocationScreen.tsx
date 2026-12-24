import { MapPin } from "phosphor-react-native";
import { useState } from "react";
import { nativeLocation } from "@/api/locationNative";
import { question } from "@/copy/question";
import { useDeps } from "@/providers/AppProviders";
import { askForLocation } from "@/providers/location";
import { QuestionView } from "./QuestionView";

/**
 * Says why we ask for the person's location, once. Continue brings up the phone's own question, and whatever they say to it moves on.
 */
export function LocationScreen() {
  const deps = useDeps();
  const [asking, setAsking] = useState(false);
  const use = () => {
    setAsking(true);
    // The answer is stored even when the phone's question fails, and that is what moves the router on.
    void askForLocation(deps, nativeLocation).catch(() => undefined);
  };
  return <QuestionView icon={MapPin} copy={question.location} onYes={use} primary busy={asking} testID="location" />;
}

import { MapPin } from "phosphor-react-native";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { nativeLocation } from "@/api/locationNative";
import { question } from "@/copy/question";
import { useDeps } from "@/providers/AppProviders";
import { askForLocation } from "@/providers/location";
import { QuestionView } from "./QuestionView";

/**
 * Says why we ask for the person's location, once. Continue brings up the phone's own question, and whatever they say to it moves on.
 * A phone that was answered already, by whoever used it before, asks nothing, so the person says no here.
 */
export function LocationScreen() {
  const deps = useDeps();
  const [asking, setAsking] = useState(false);
  const [phoneAsks, setPhoneAsks] = useState<boolean | null>(null);
  useEffect(() => {
    nativeLocation.permission().then(
      ({ status, canAskAgain }) => setPhoneAsks(status !== "granted" && canAskAgain),
      () => setPhoneAsks(true),
    );
  }, []);

  const use = () => {
    setAsking(true);
    // The answer is stored even when the phone's question fails, and that is what moves the router on.
    void askForLocation(deps, nativeLocation).catch(() => undefined);
  };
  if (phoneAsks === null) return <View className="flex-1 bg-bg" />;
  return (
    <QuestionView
      icon={MapPin}
      copy={phoneAsks ? question.location : { ...question.location, note: question.location.noteNotAsked }}
      onYes={use}
      onNo={phoneAsks ? undefined : () => deps.localFlags.answerLocation(false)}
      primary={phoneAsks}
      busy={asking}
      testID="location"
    />
  );
}

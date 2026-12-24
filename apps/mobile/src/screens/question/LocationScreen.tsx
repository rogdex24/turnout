import { MapPin } from "phosphor-react-native";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { sameMember } from "@/api/location";
import { nativeLocation } from "@/api/locationNative";
import { question } from "@/copy/question";
import { useDeps } from "@/providers/AppProviders";
import { askForLocation, askPhone } from "@/providers/location";
import { QuestionView } from "./QuestionView";

/**
 * Whether the phone will bring up its own question. When it cannot say, no: the screen then has both answers itself, and a
 * permission that is there already is never taken for this person's yes.
 */
const readPhoneAsks = () =>
  nativeLocation.permission().then(
    ({ status, canAskAgain }) => status !== "granted" && canAskAgain,
    () => false,
  );

/**
 * Says why we ask for the person's location, once. Continue brings up the phone's own question, and whatever they say to it moves on.
 * A phone that was answered already, by whoever used it before, asks nothing, so the person says no here.
 */
export function LocationScreen() {
  const deps = useDeps();
  const [asking, setAsking] = useState(false);
  const [phoneAsks, setPhoneAsks] = useState<boolean | null>(null);
  useEffect(() => {
    void readPhoneAsks().then(setPhoneAsks);
  }, []);

  const use = async () => {
    setAsking(true);
    // The answer is stored even when the phone's question fails, and that is what moves the router on.
    if (!phoneAsks) return askForLocation(deps, nativeLocation);
    const same = sameMember(deps.prefs);
    // With one button the phone's question is where they can say no. The permission can have changed since the screen came up, in the
    // phone's settings: when that question will not come, this tap is no answer yet.
    const comes = await readPhoneAsks();
    if (!same()) return;
    if (comes) return askPhone(deps, nativeLocation);
    setPhoneAsks(false);
    setAsking(false);
  };
  if (phoneAsks === null) return <View className="flex-1 bg-bg" />;
  return (
    <QuestionView
      icon={MapPin}
      copy={phoneAsks ? question.location : { ...question.location, note: question.location.noteNotAsked }}
      onYes={() => void use().catch(() => undefined)}
      onNo={phoneAsks ? undefined : () => deps.localFlags.answerLocation(false)}
      primary={phoneAsks}
      busy={asking}
      testID="location"
    />
  );
}

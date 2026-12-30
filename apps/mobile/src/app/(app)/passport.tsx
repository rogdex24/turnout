// Guide screen: the passport, after the board (GUIDE_SCREENS in boardTrace.test.ts).
import { useRouter } from "expo-router";
import { PassportScreen } from "@/screens/passport/PassportScreen";

export default function Passport() {
  const router = useRouter();
  return (
    <PassportScreen
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/you"))}
      onOpenEvent={(id) => router.push({ pathname: "/event/[id]", params: { id, from: "link" } })}
      onSeeEvents={() => router.replace("/")}
    />
  );
}

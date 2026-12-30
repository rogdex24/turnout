// Guide screen: the places, after the board (GUIDE_SCREENS in boardTrace.test.ts).
import { useRouter } from "expo-router";
import { PlacesScreen } from "@/screens/places/PlacesScreen";

export default function Places() {
  const router = useRouter();
  return (
    <PlacesScreen
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      onOpenPlace={(slug) => router.push({ pathname: "/places/[slug]", params: { slug } })}
      onSeeEvents={() => router.replace("/")}
    />
  );
}

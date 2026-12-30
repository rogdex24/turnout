// Guide screen: one place, after the board (GUIDE_SCREENS in boardTrace.test.ts).
import { useLocalSearchParams, useRouter } from "expo-router";
import { PlaceScreen } from "@/screens/places/PlaceScreen";

export default function Place() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return (
    <PlaceScreen
      slug={slug}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      onSeePlaces={() => router.replace("/places")}
      onOpenEvent={(id) => router.push({ pathname: "/event/[id]", params: { id, from: "place" } })}
    />
  );
}

// Guide screen: search, after the board (GUIDE_SCREENS in boardTrace.test.ts).
import { useIsFocused, useRouter } from "expo-router";
import { SearchScreen } from "@/screens/search/SearchScreen";

export default function Search() {
  const router = useRouter();
  const front = useIsFocused();
  return (
    <SearchScreen
      front={front}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      onOpenEvent={(id) => router.push({ pathname: "/event/[id]", params: { id, from: "search" } })}
    />
  );
}

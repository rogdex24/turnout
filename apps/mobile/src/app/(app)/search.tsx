// Guide screen: search, after the board (GUIDE_SCREENS in boardTrace.test.ts).
import { useRouter } from "expo-router";
import { SearchScreen } from "@/screens/search/SearchScreen";

export default function Search() {
  const router = useRouter();
  return (
    <SearchScreen
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      onOpenEvent={(id) => router.push({ pathname: "/event/[id]", params: { id, from: "search" } })}
    />
  );
}

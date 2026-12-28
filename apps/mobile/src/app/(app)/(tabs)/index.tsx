// Board: B5.1
import { useRouter } from "expo-router";
import { HomeScreen } from "@/screens/home/HomeScreen";

export default function Home() {
  const router = useRouter();
  return (
    <HomeScreen
      onOpenEvent={(id) => router.push({ pathname: "/event/[id]", params: { id, from: "home" } })}
      onOpenPicks={(slug) => router.push({ pathname: "/picks/[slug]", params: { slug } })}
      onOpenPlaces={() => router.push("/places")}
      onSearch={() => router.push("/search")}
    />
  );
}

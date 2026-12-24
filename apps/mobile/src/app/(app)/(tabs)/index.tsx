// Board: B5.1
import { useRouter } from "expo-router";
import { HomeScreen } from "@/screens/home/HomeScreen";

export default function Home() {
  const router = useRouter();
  return (
    <HomeScreen
      onOpenEvent={(id) => router.push({ pathname: "/event/[id]", params: { id, from: "home" } })}
      onSearch={() => router.push("/search")}
    />
  );
}

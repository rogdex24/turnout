// Board: B14.1
import { useRouter } from "expo-router";
import { TermsView } from "@/screens/settings/TermsView";

export default function SettingsTerms() {
  const router = useRouter();
  return <TermsView onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))} />;
}

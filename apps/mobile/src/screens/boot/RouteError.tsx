import { type ErrorBoundaryProps, router } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";
import { reportError } from "@/analytics";
import { common } from "@/copy/common";
import { ErrorState } from "@/ui/ErrorState";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { TextButton } from "@/ui/primitives/TextButton";

/**
 * What a route shows in place of a screen that threw while drawing (Expo Router's `ErrorBoundary`): a retry that draws it again,
 * and a way back to Home. The error goes to Sentry only when the person has turned on sharing.
 */
export function RouteError({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => reportError(error), [error]);
  const goHome = () => {
    try {
      router.replace("/");
    } catch {
      // The root layout itself failed, so there is no navigator to move yet; the retry below draws it again at its current route.
    }
    void retry();
  };
  return (
    <SafeAreaView className="flex-1 bg-bg" testID="route-error">
      <View className="flex-1 justify-center">
        <ErrorState message={common.routeError.message} onRetry={() => void retry()} />
        <TextButton title={common.routeError.home} onPress={goHome} className="mb-8 self-center" testID="route-error-home" />
      </View>
    </SafeAreaView>
  );
}

import { ArrowCircleUp } from "phosphor-react-native";
import { Linking, View } from "react-native";
import { common } from "@/copy/common";
import { Button } from "@/ui/primitives/Button";
import { Icon } from "@/ui/primitives/Icon";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";

const copy = common.updateRequired;

/** This build is older than the server's minimum: one sentence and, where the app has a store page, a button that opens it. */
export function UpdateRequired({ storeUrl }: { storeUrl: string | null }) {
  return (
    <SafeAreaView className="flex-1 bg-bg" testID="update-required">
      <View className="flex-1 items-center justify-center px-6">
        <View className="items-center" accessibilityRole="alert" accessible>
          <Icon icon={ArrowCircleUp} tone="muted" />
          <Text variant="title-large" className="mt-3 text-center">
            {copy.title}
          </Text>
          <Text variant="body" className="mt-2 text-center text-muted">
            {storeUrl ? copy.body : copy.noStore}
          </Text>
        </View>
        {storeUrl ? (
          <Button
            className="mt-6"
            title={copy.button}
            onPress={() => void Linking.openURL(storeUrl).catch(() => undefined)}
            testID="update-open-store"
          />
        ) : null}
      </View>
    </SafeAreaView>
  );
}

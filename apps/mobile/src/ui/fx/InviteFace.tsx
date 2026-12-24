import { colors } from "@turnout/design-tokens";
import { View } from "react-native";
import { invite } from "@/copy/invite";
import { Text } from "../primitives/Text";
import { CARD_RATIO, CardBody, CardStub, TEAR } from "./InviteCard";
import { fade, LIGHT } from "./light";
import { Mark } from "./Mark";
import { PrintedName } from "./PrintedName";

/** The front of the invite: the mark, who it is for, and the stub. While the name is `typing` it is stamped on letter by letter. */
export function InviteFace({ width, name, typing = false }: { width: number; name: string; typing?: boolean }) {
  return (
    <View accessible accessibilityLabel={name.trim() ? invite.cardLabel(name.trim()) : invite.cardEmpty} className="flex-1">
      <CardBody width={width}>
        <View className="flex-row items-center justify-between">
          <Mark size={40} />
          <Text variant="label" className="text-on-photo">
            {invite.kind}
          </Text>
        </View>
        <View>
          <Text variant="meta" className="text-on-photo">
            {invite.forLine}
          </Text>
          <PrintedName
            text={name}
            width={width - 40}
            height={width * CARD_RATIO * TEAR - 108}
            maxSize={Math.round(width * 0.34)}
            typing={typing}
          />
        </View>
      </CardBody>
      <CardStub>
        <Text variant="control" className="text-on-photo">
          {invite.city}
        </Text>
        <Text variant="label" className="text-on-photo">
          {invite.admit}
        </Text>
      </CardStub>
    </View>
  );
}

const [hot, mid] = LIGHT;

/** The back of a person's own invite: the mark, stamped large in its own light. The front says the same words, so this is not read out. */
export function InviteBack({ width }: { width: number }) {
  const mark = Math.round(width * 0.56);
  return (
    <View className="flex-1" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="invite-back">
      <View className="items-center justify-center" style={{ height: width * CARD_RATIO * TEAR }}>
        <View
          className="absolute"
          style={{
            width: width * 1.1,
            height: width * 1.1,
            backgroundImage: `radial-gradient(circle closest-side, ${fade(mid, 0.55)}, ${fade(mid, 0)})`,
          }}
        />
        <View style={{ transform: [{ translateY: 2 }] }} className="absolute">
          <Mark size={mark} color={colors.dark.stage} />
        </View>
        <Mark size={mark} color={hot} />
      </View>
      <CardStub>
        <Text variant="control" className="text-on-photo">
          {invite.city}
        </Text>
        <Text variant="label" className="text-on-photo">
          {invite.kind}
        </Text>
      </CardStub>
    </View>
  );
}

import { colors as palette } from "@turnout/design-tokens";
import type { Icon as PhosphorIcon } from "phosphor-react-native";
import { View } from "react-native";
import { fade, LIGHT } from "./fx/light";
import { useColors } from "./theme";

const SIZE = 38;
/** The edge every raised thing catches: a hairline of ivory along its top. */
export const EDGE = `inset 0 1px 0 ${fade(palette.dark.onPhoto, 0.14)}`;

/** The icon of a row in a small raised well. Not `lit`, it is only gray: a switch that is off, or a row that leaves. */
export function IconWell({ icon: Glyph, lit = true }: { icon: PhosphorIcon; lit?: boolean }) {
  const colors = useColors();
  return (
    <View
      className="items-center justify-center rounded-field bg-surface-raised"
      style={{ width: SIZE, height: SIZE, boxShadow: lit ? EDGE : undefined }}
    >
      <Glyph
        size={21}
        color={lit ? colors.onPhoto : colors.muted}
        weight={lit ? "duotone" : "regular"}
        duotoneColor={LIGHT[1]}
        duotoneOpacity={0.55}
      />
    </View>
  );
}

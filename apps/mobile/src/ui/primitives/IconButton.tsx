import { sizes } from "@turnout/design-tokens";
import { GlassView } from "expo-glass-effect";
import type { Icon as PhosphorIcon } from "phosphor-react-native";
import { Pressable, type PressableProps } from "react-native";
import { cn } from "../cn";
import { useGlass } from "../glass";
import { useColors } from "../theme";
import { Icon, type IconTone, type IconWeight } from "./Icon";
import { resolveStyle, scaleOnPress } from "./press";

export interface IconButtonProps extends Omit<PressableProps, "children"> {
  icon: PhosphorIcon;
  /** The accessible name. Icon buttons have no visible label. */
  label: string;
  /** A hairline ring in the outline color. */
  ring?: boolean;
  /** Over a photo: a scrim disc and the on-photo icon color. Floats, so it is glass where glass is drawn. */
  onPhoto?: boolean;
  /** Floats over content, like the back button of a pushed screen: interactive glass on iOS 26 (DESIGN.md, Liquid Glass). */
  floating?: boolean;
  tone?: IconTone;
  /** Fill marks an on state, such as a saved reel. */
  weight?: IconWeight;
  className?: string;
}

/** A 44 dp round icon button. */
export function IconButton({
  icon,
  label,
  ring = false,
  onPhoto = false,
  floating = false,
  tone,
  weight,
  className,
  style,
  ...rest
}: IconButtonProps) {
  const colors = useColors();
  const glass = useGlass() && (floating || onPhoto);
  const button = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={0}
      className={cn(
        "items-center justify-center rounded-pill",
        ring && "border border-outline",
        onPhoto && !glass && "border border-line bg-scrim",
        className,
      )}
      style={(state) => [{ width: sizes.hitMin, height: sizes.hitMin }, scaleOnPress(state), resolveStyle(style, state)]}
      {...rest}
    >
      <Icon icon={icon} tone={tone ?? (onPhoto ? "onPhoto" : "ink")} weight={weight} />
    </Pressable>
  );
  if (!glass) return button;
  // On a photo the glass is held dark and tinted with the scrim, so the on-photo icon reads over a white photo.
  return (
    <GlassView
      isInteractive
      glassEffectStyle="regular"
      colorScheme={onPhoto ? "dark" : "auto"}
      tintColor={onPhoto ? colors.scrim : undefined}
      style={{ width: sizes.hitMin, height: sizes.hitMin, borderRadius: sizes.hitMin / 2 }}
      testID="icon-button-glass"
    >
      {button}
    </GlassView>
  );
}

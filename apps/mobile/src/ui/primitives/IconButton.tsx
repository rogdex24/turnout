import { sizes } from "@turnout/design-tokens";
import { GlassView } from "expo-glass-effect";
import type { Icon as PhosphorIcon } from "phosphor-react-native";
import { cn } from "../cn";
import { useGlass } from "../glass";
import { Pop } from "../motion";
import { useColors } from "../theme";
import { Icon, type IconTone, type IconWeight } from "./Icon";
import { Press, type PressProps } from "./press";

export interface IconButtonProps extends Omit<PressProps, "children" | "effect"> {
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
  /** The button is a toggle and it is on: the icon pops when it turns on. */
  on?: boolean;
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
  on = false,
  className,
  style,
  ...rest
}: IconButtonProps) {
  const colors = useColors();
  const glass = useGlass() && (floating || onPhoto);
  const button = (
    <Press
      effect="scaleSmall"
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={0}
      className={cn(
        "items-center justify-center rounded-pill",
        ring && "border border-outline",
        onPhoto && !glass && "border border-line bg-scrim",
        className,
      )}
      style={[{ width: sizes.hitMin, height: sizes.hitMin }, style]}
      {...rest}
    >
      <Pop on={on}>
        <Icon icon={icon} tone={tone ?? (onPhoto ? "onPhoto" : "ink")} weight={weight} />
      </Pop>
    </Press>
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

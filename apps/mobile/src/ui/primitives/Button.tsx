import { cva, type VariantProps } from "class-variance-authority";
import type { Icon as PhosphorIcon } from "phosphor-react-native";
import { View } from "react-native";
import { cn } from "../cn";
import { DotsToTick } from "../fx/DotsToTick";
import { LIGHT } from "../fx/light";
import { Sheen } from "../fx/Sheen";
import { Pop } from "../motion";
import { useColors } from "../theme";
import { Icon, type IconWeight } from "./Icon";
import { Press, type PressProps } from "./press";
import { Text } from "./Text";

const button = cva("items-center justify-center rounded-pill px-6", {
  variants: {
    variant: {
      primary: "min-h-15 bg-lip py-2",
      secondary: "min-h-12 border border-outline bg-transparent py-1.5",
    },
    disabled: { true: "opacity-40", false: "" },
  },
  defaultVariants: { variant: "primary", disabled: false },
});

const label = cva("shrink text-center", {
  variants: { variant: { primary: "text-on-primary", secondary: "text-ink" } },
  defaultVariants: { variant: "primary" },
});

export interface ButtonProps extends Omit<PressProps, "children" | "disabled" | "effect">, Pick<VariantProps<typeof button>, "variant"> {
  /** The visible label, also the accessibility label. */
  title: string;
  disabled?: boolean;
  /** Work is under way: dots run where the label was, and a second press does nothing. */
  loading?: boolean;
  /** The work went through: the dots meet and draw a tick. The screen leaves it on until it moves on. */
  done?: boolean;
  /** An icon before the label. */
  icon?: PhosphorIcon;
  /** Fill marks an on state, such as Saved. */
  iconWeight?: IconWeight;
  /** The button is a toggle and it is on: the icon pops when it turns on. */
  on?: boolean;
  /** A streak of light crosses it a few times: the one action a page is about, such as Book. */
  sheen?: boolean;
  className?: string;
}

/**
 * The pill button: at least 56 dp tall when primary and 48 when secondary (it grows when a large text size wraps the label). The primary
 * one stands up from the page on a lip and sinks onto it under the finger; the secondary one shrinks a little.
 */
export function Button({
  title,
  variant,
  className,
  disabled,
  loading = false,
  done = false,
  icon,
  iconWeight,
  on = false,
  sheen = false,
  ...rest
}: ButtonProps) {
  const colors = useColors();
  const busy = loading || done;
  const off = !!disabled || busy;
  const secondary = variant === "secondary";
  return (
    <Press
      effect={secondary ? "scale" : "sink"}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: off, busy: loading }}
      disabled={off}
      face={sheen && !off ? <Sheen color={LIGHT[0]} strength={0.7} /> : null}
      className={cn(button({ variant, disabled: !!disabled }), className)}
      {...rest}
    >
      {/* The label keeps its room under the dots, so the button never changes size. */}
      <View className={cn("shrink flex-row items-center justify-center gap-2", busy && "opacity-0")}>
        {icon ? (
          <Pop on={on}>
            <Icon icon={icon} size="sm" weight={iconWeight} tone={secondary ? "ink" : "onPrimary"} />
          </Pop>
        ) : null}
        <Text variant="control" className={label({ variant })}>
          {title}
        </Text>
      </View>
      {busy ? (
        <View className="absolute inset-0 items-center justify-center">
          <DotsToTick done={done} color={secondary ? colors.ink : colors.onPrimary} />
        </View>
      ) : null}
    </Press>
  );
}

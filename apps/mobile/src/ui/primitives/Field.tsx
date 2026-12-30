import { sizes } from "@turnout/design-tokens";
import { type ComponentRef, type ReactNode, type Ref, useContext, useState } from "react";
import { TextInput, type TextInputProps, View } from "react-native";
import { AutoFocusContext } from "../autoFocus";
import { cn } from "../cn";
import { isLargeText, useFontScale } from "../textScale";
import { useColors } from "../theme";
import { scalingFor } from "../typography";
import { Text } from "./Text";

/** What a ref to the field's input holds: `focus()`, `blur()` and the rest. */
export type FieldInput = ComponentRef<typeof TextInput>;

export interface FieldProps extends Omit<TextInputProps, "style"> {
  /** The label above the field, also the accessible name. */
  label: string;
  /** Leaves the label to screen readers, for a field whose place says what it is, such as search. */
  hideLabel?: boolean;
  /** Help below the field, in muted text. */
  help?: string;
  /** An error replaces the help. It is not red: the border stays ink and the words say what to do. */
  error?: string | null;
  /** Content before the input, such as the +91 prefix. */
  prefix?: ReactNode;
  /** Content after the input, such as a clear button. */
  suffix?: ReactNode;
  /** Keep the input on one line at every text size, for a short value such as a phone number. */
  singleLine?: boolean;
  /** For the height of a long multiline field. */
  inputStyle?: TextInputProps["style"];
  /** The text input itself, for a screen that moves focus to it. */
  inputRef?: Ref<FieldInput>;
  className?: string;
}

/** A 56 dp text field: label above, outline border, help or error below. */
export function Field({
  label,
  hideLabel = false,
  help,
  error,
  prefix,
  suffix,
  singleLine = false,
  inputStyle,
  inputRef,
  className,
  onFocus,
  onBlur,
  ...input
}: FieldProps) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  const focusAllowed = useContext(AutoFocusContext);
  const below = error ?? help;
  // A single line cuts a long placeholder or value off at a large text size, so there the input wraps like a multiline one but
  // still submits on the return key. A wrapping input is taller than one line, so a short value opts out with `singleLine`.
  const wraps = isLargeText(useFontScale()) && !input.multiline && !singleLine;
  return (
    <View className={className}>
      {hideLabel ? null : (
        <Text variant="control" className="mb-2 font-semibold">
          {label}
        </Text>
      )}
      <View
        className={cn("flex-row items-center rounded-field border bg-surface px-4", focused || error ? "border-ink" : "border-outline")}
        style={{ minHeight: sizes.field }}
      >
        {prefix}
        <TextInput
          ref={inputRef}
          accessibilityLabel={label}
          accessibilityHint={below ?? undefined}
          placeholderTextColor={colors.muted}
          selectionColor={colors.ink}
          cursorColor={colors.ink}
          {...scalingFor("title")}
          {...(wraps ? { multiline: true, submitBehavior: "blurAndSubmit" as const } : null)}
          className="flex-1 py-2 font-sans text-title text-ink"
          style={inputStyle}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          {...input}
          autoFocus={(input.autoFocus ?? false) && focusAllowed}
        />
        {suffix}
      </View>
      {below ? (
        <Text variant="meta" className={cn("mt-2", error ? "text-ink" : "text-muted")} accessibilityLiveRegion={error ? "polite" : "none"}>
          {below}
        </Text>
      ) : null}
    </View>
  );
}

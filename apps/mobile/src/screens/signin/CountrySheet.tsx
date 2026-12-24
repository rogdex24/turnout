import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { motion, colors as palette, springs, typography } from "@turnout/design-tokens";
import { Check, MagnifyingGlass, X } from "phosphor-react-native";
import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Modal, Pressable, TextInput, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { common } from "@/copy/common";
import { signin } from "@/copy/signin";
import { fade, LIGHT } from "@/ui/fx/light";
import { moments } from "@/ui/moments";
import { FadeIn, Pop, Reveal } from "@/ui/motion";
import { IconButton } from "@/ui/primitives/IconButton";
import { Press } from "@/ui/primitives/press";
import { Text } from "@/ui/primitives/Text";
import { useColors } from "@/ui/theme";
import { scalingFor } from "@/ui/typography";
import { type Country, type CountryRow, deviceCountry, findCountries } from "./phone";

const [HOT, MID] = LIGHT;
const copy = signin.countries;
/** The rows a phone can show at once: these arrive one after another, the rest are there when they are scrolled to. */
const ARRIVING = 11;
/** The picked row lights up before the sheet goes. */
const PICKED_MS = 160;

export interface CountrySheetProps {
  /** The one the field is set to. */
  country: Country;
  onPick: (country: Country) => void;
  onClose: () => void;
}

/**
 * The countries over the phone step: a search, India and this phone's own country first, then the rest by name. The sheet comes up on a
 * spring and follows a finger down; mount it to open it, and it calls back once it has gone.
 */
export function CountrySheet({ country, onPick, onClose }: CountrySheetProps) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const still = useReducedMotion();
  const colors = useColors();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(country);
  const [first] = useState(() => [...new Set<Country>(["IN", deviceCountry() ?? "IN", country])]);
  const list = useRef<FlashListRef<CountryRow>>(null);
  const leaving = useSharedValue(false);
  const top = insets.top + 12;
  const travel = height - top;
  const open = useSharedValue(0);
  const drag = useSharedValue(0);

  useEffect(() => {
    open.set(still ? withTiming(1, { duration: motion.fadeMs }) : withSpring(1, springs.gentle));
  }, [open, still]);

  const leave = (then: () => void, after = 0) => {
    if (leaving.get()) return;
    leaving.set(true);
    open.set(
      withDelay(
        after,
        withTiming(0, { duration: 240, easing: Easing.in(Easing.quad) }, () => {
          scheduleOnRN(then);
        }),
      ),
    );
  };
  const close = () => leave(onClose);
  const pick = (next: Country) => {
    if (leaving.get()) return;
    moments.selection();
    setPicked(next);
    leave(() => onPick(next), PICKED_MS);
  };
  const search = (text: string) => {
    setQuery(text);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  };

  const pull = Gesture.Pan()
    .activeOffsetY(8)
    .onUpdate((event) => {
      drag.set(Math.max(0, event.translationY));
    })
    .onEnd((event) => {
      if (event.translationY > 110 || event.velocityY > 800) scheduleOnRN(close);
      else drag.set(withSpring(0, springs.gentle));
    });

  const scrimStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, open.get()) * (1 - 0.6 * Math.min(1, drag.get() / travel)) }));
  const panelStyle = useAnimatedStyle(() =>
    still ? { opacity: open.get() } : { transform: [{ translateY: Math.max(0, 1 - open.get()) * travel + drag.get() }] },
  );

  const rows = findCountries(query, first);
  const lastOfFirst = query.trim() === "" ? first.length - 1 : -1;
  return (
    <Modal visible transparent animationType="none" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Animated.View className="absolute inset-0 bg-scrim" style={scrimStyle}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={common.close}
            className="flex-1"
            onPress={close}
            testID="country-scrim"
          />
        </Animated.View>
        <Animated.View
          className="flex-1 overflow-hidden rounded-t-sheet border-line border-x border-t bg-stage-raised"
          style={[{ marginTop: top }, panelStyle]}
          testID="country-sheet"
        >
          {/* Lit from its top edge, like glass held under the stage's light. */}
          <View
            className="absolute inset-x-0 top-0 h-72"
            pointerEvents="none"
            style={{
              backgroundImage: `radial-gradient(ellipse at 70% 0%, ${fade(MID, 0.22)}, ${fade(MID, 0)} 60%)`,
            }}
          />
          <View
            className="absolute inset-x-0 top-0 h-px"
            pointerEvents="none"
            style={{ backgroundImage: `linear-gradient(90deg, ${fade(HOT, 0)}, ${fade(HOT, 0.6)} 70%, ${fade(HOT, 0)})` }}
          />
          <GestureDetector gesture={pull}>
            <View className="px-5 pt-2.5">
              <View className="mb-4 h-1 w-10 self-center rounded-pill bg-on-photo opacity-40" accessible={false} />
              <Text variant="title-large" accessibilityRole="header" className="text-on-photo">
                {copy.title}
              </Text>
              <View className="mt-4 mb-2 min-h-13 flex-row items-center gap-3 rounded-pill border border-outline bg-stage pl-4">
                <MagnifyingGlass size={20} color={colors.stageMuted} />
                <TextInput
                  value={query}
                  onChangeText={search}
                  accessibilityLabel={copy.search}
                  placeholder={copy.searchHint}
                  placeholderTextColor={colors.stageMuted}
                  selectionColor={HOT}
                  cursorColor={HOT}
                  keyboardAppearance="dark"
                  autoCorrect={false}
                  autoCapitalize="none"
                  autoComplete="off"
                  returnKeyType="search"
                  {...scalingFor("body")}
                  className="flex-1 py-3 font-sans text-on-photo"
                  style={{ fontSize: typography.body.fontSize }}
                  testID="country-search"
                />
                {query === "" ? null : <IconButton icon={X} label={copy.clear} onPress={() => search("")} testID="country-search-clear" />}
              </View>
            </View>
          </GestureDetector>
          <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={top} className="flex-1">
            <FlashList
              ref={list}
              data={rows}
              keyExtractor={(row) => row.iso}
              extraData={picked}
              getItemType={() => "country"}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: insets.bottom + 16 }}
              ListEmptyComponent={
                <FadeIn className="px-2 pt-6">
                  <Text variant="body" className="text-stage-muted" accessibilityLiveRegion="polite">
                    {copy.none}
                  </Text>
                </FadeIn>
              }
              renderItem={({ item, index }) => {
                const row = <CountryLine row={item} chosen={item.iso === picked} onPress={() => pick(item.iso)} />;
                return (
                  <>
                    {index < ARRIVING ? <Reveal index={index}>{row}</Reveal> : row}
                    {index === lastOfFirst ? <View className="mx-2 my-2 h-px bg-line" /> : null}
                  </>
                );
              }}
            />
          </KeyboardAvoidingView>
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

function CountryLine({ row, chosen, onPress }: { row: CountryRow; chosen: boolean; onPress: () => void }) {
  return (
    <Press
      effect="dim"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={copy.row(row.name, row.dial)}
      accessibilityState={{ selected: chosen }}
      className="min-h-15 flex-row items-center gap-3 overflow-hidden rounded-card px-2 py-1.5"
      style={chosen ? { backgroundColor: fade(palette.dark.onPhoto, 0.08) } : null}
      testID={`country-${row.iso}`}
    >
      <View className="h-11 w-11 items-center justify-center rounded-pill bg-stage">
        <Text variant="title" allowFontScaling={false} style={{ fontSize: 28, lineHeight: 34 }}>
          {row.flag}
        </Text>
      </View>
      <Text variant="body" className="flex-1 font-medium text-on-photo">
        {row.name}
      </Text>
      <Text variant="body" tabular className={chosen ? "text-on-photo" : "text-stage-muted"}>
        {`+${row.dial}`}
      </Text>
      <View className={chosen ? "w-6" : "w-6 opacity-0"}>
        <Pop on={chosen}>
          <Check size={20} color={HOT} weight="bold" />
        </Pop>
      </View>
    </Press>
  );
}

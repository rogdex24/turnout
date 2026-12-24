import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { colors as palette, typography } from "@turnout/design-tokens";
import { Check, MagnifyingGlass, X } from "phosphor-react-native";
import { useRef, useState } from "react";
import { KeyboardAvoidingView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { signin } from "@/copy/signin";
import { LiftSheet, useLiftTop } from "@/ui/fx/LiftSheet";
import { fade, LIGHT } from "@/ui/fx/light";
import { moments } from "@/ui/moments";
import { FadeIn, Pop, Reveal } from "@/ui/motion";
import { IconButton } from "@/ui/primitives/IconButton";
import { Press } from "@/ui/primitives/press";
import { Text } from "@/ui/primitives/Text";
import { useColors } from "@/ui/theme";
import { scalingFor } from "@/ui/typography";
import { type Country, type CountryRow, deviceCountry, findCountries } from "./phone";

const [HOT] = LIGHT;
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
  const colors = useColors();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(country);
  const [first] = useState(() => [...new Set<Country>(["IN", deviceCountry() ?? "IN", country])]);
  const list = useRef<FlashListRef<CountryRow>>(null);
  const top = useLiftTop();

  const pick = (next: Country, leave: (then: () => void, after: number) => boolean) => {
    if (!leave(() => onPick(next), PICKED_MS)) return;
    moments.selection();
    setPicked(next);
  };
  const search = (text: string) => {
    setQuery(text);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  };

  const rows = findCountries(query, first);
  const lastOfFirst = query.trim() === "" ? first.length - 1 : -1;
  return (
    <LiftSheet
      title={copy.title}
      onClose={onClose}
      testID="country"
      header={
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
      }
    >
      {(leave) => (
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
              const row = <CountryLine row={item} chosen={item.iso === picked} onPress={() => pick(item.iso, leave)} />;
              return (
                <>
                  {index < ARRIVING ? <Reveal index={index}>{row}</Reveal> : row}
                  {index === lastOfFirst ? <View className="mx-2 my-2 h-px bg-line" /> : null}
                </>
              );
            }}
          />
        </KeyboardAvoidingView>
      )}
    </LiftSheet>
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

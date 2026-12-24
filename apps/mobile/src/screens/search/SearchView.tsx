import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { SEARCH_TEXT_MAX } from "@turnout/contract/app/stats";
import { CaretLeft, MagnifyingGlass, X } from "phosphor-react-native";
import { useEffect, useRef } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import type { SearchAnswer } from "@/api/events";
import { common } from "@/copy/common";
import { home } from "@/copy/home";
import { search } from "@/copy/search";
import { type TileRow, tileRows } from "@/model/eventList";
import { EventTileRow } from "@/screens/home/EventCard";
import { useAnnounce } from "@/ui/announce";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { Field, type FieldInput } from "@/ui/primitives/Field";
import { IconButton } from "@/ui/primitives/IconButton";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { SkeletonRow } from "@/ui/SkeletonRow";

export type SearchState =
  /** Too little is typed to search for. */
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; kind: NonNullable<ErrorStateProps["kind"]> }
  | ({ status: "ready" } & SearchAnswer);

export interface SearchViewProps {
  /** The field as it is typed. */
  value: string;
  onChangeText: (text: string) => void;
  onSubmit: () => void;
  state: SearchState;
  /** A result was pressed, whichever way its page opens. */
  onOpened: (eventId: string) => void;
  onOpenEvent: (eventId: string) => void;
  onRetry: () => void;
  onBack: () => void;
}

/** Nothing matched, not even nearly. It appears while the person types, so it is spoken: Android reads the live region, iOS is told. */
function Nothing() {
  useAnnounce(`${search.empty.title}. ${search.empty.body}`);
  return (
    <View className="flex-1" accessibilityLiveRegion="polite">
      <EmptyState icon={MagnifyingGlass} title={search.empty.title} body={search.empty.body} />
    </View>
  );
}

/** The line over the tiles: how many events matched, and that these are the best of them when there are more. */
function summary({ events, total, closest }: SearchAnswer): string {
  if (closest) return search.closest;
  return total > events.length ? search.best(events.length, total) : home.days.events(total);
}

function Results({ answer, onOpened, onOpenEvent }: { answer: SearchAnswer } & Pick<SearchViewProps, "onOpened" | "onOpenEvent">) {
  const list = useRef<FlashListRef<TileRow>>(null);
  const shown = useRef(answer.text);
  useEffect(() => {
    if (shown.current === answer.text) return;
    shown.current = answer.text;
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [answer.text]);
  return (
    <FlashList<TileRow>
      ref={list}
      data={tileRows(answer.events)}
      keyExtractor={(item) => item.key}
      getItemType={(item) => (item.events.length === 1 ? "wide" : "tiles")}
      // New results start from the top, so the first row in view is not held in place.
      maintainVisibleContentPosition={{ disabled: true }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      ListHeaderComponent={
        <Text variant="meta" tabular className="px-4 pb-3 text-muted" accessibilityLiveRegion="polite" testID="search-summary">
          {summary(answer)}
        </Text>
      }
      renderItem={({ item }) => <EventTileRow events={item.events} dated from="search" onOpened={onOpened} onPress={onOpenEvent} />}
    />
  );
}

/** The search screen: the field with its back button, then a line of help, or the events that match as tiles. */
export function SearchView({ value, onChangeText, onSubmit, state, onOpened, onOpenEvent, onRetry, onBack }: SearchViewProps) {
  const field = useRef<FieldInput>(null);
  return (
    <SafeAreaView className="flex-1 bg-bg" edges={["top"]} testID="search">
      <View className="flex-row items-center gap-1 pb-3 pl-2 pr-4 pt-2">
        <IconButton icon={CaretLeft} label={common.back} onPress={onBack} floating testID="back" />
        <Field
          className="flex-1"
          label={search.label}
          hideLabel
          placeholder={search.placeholder}
          inputRef={field}
          value={value}
          onChangeText={onChangeText}
          onSubmitEditing={onSubmit}
          maxLength={SEARCH_TEXT_MAX}
          returnKeyType="search"
          // Names of places and hosts are not in the phone's dictionary, and it would write another word.
          autoCorrect={false}
          autoCapitalize="none"
          autoFocus
          testID="search-input"
          suffix={
            value === "" ? null : (
              <IconButton
                icon={X}
                label={search.clear}
                className="-mr-3"
                onPress={() => {
                  onChangeText("");
                  field.current?.focus();
                }}
                testID="search-clear"
              />
            )
          }
        />
      </View>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} className="flex-1">
        {state.status === "idle" ? (
          <Text variant="body" className="px-4 text-muted">
            {search.help}
          </Text>
        ) : state.status === "loading" ? (
          <View testID="search-loading">
            <SkeletonRow card />
            <SkeletonRow />
            <SkeletonRow />
          </View>
        ) : state.status === "error" ? (
          <ErrorState kind={state.kind} onRetry={onRetry} />
        ) : state.events.length === 0 ? (
          <Nothing />
        ) : (
          <Results answer={state} onOpened={onOpened} onOpenEvent={onOpenEvent} />
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

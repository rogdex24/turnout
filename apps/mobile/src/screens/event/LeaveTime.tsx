import { useQuery } from "@tanstack/react-query";
import type { ApiEventDetail } from "@turnout/contract/events";
import { hostApp } from "@turnout/contract/hostLink";
import { sizes } from "@turnout/design-tokens";
import { DoorOpen, Minus, Plus } from "phosphor-react-native";
import { useState, useSyncExternalStore } from "react";
import { Linking, Platform, View } from "react-native";
import { telemetry } from "@/analytics";
import { useSaves } from "@/api/activity";
import { bookingQuery } from "@/api/booking";
import { goingAloneQuery } from "@/api/goingAlone";
import { hasPlan, leaveTimesText, onLeaveTimes, readLeaveTimes, setLeaveTime } from "@/api/leaveTimes";
import { rsvpQuery } from "@/api/rsvp";
import { leave as copy } from "@/copy/leave";
import { settings } from "@/copy/settings";
import { calendarUrl } from "@/model/externalLink";
import {
  clampLeave,
  defaultLeave,
  LEAVE_STEP,
  type LeaveCard,
  leaveCard,
  leaveRange,
  leaveSlots,
  leaveStart,
  leaveWords,
} from "@/model/leaveTime";
import { istWhen } from "@/model/planTime";
import { useDeps } from "@/providers/AppProviders";
import { useSessionState } from "@/providers/hooks";
import { useNow } from "@/providers/useNow";
import { usePushPermission } from "@/providers/usePushPermission";
import { Roll } from "@/ui/fx/Roll";
import { useTurned } from "@/ui/fx/useTurned";
import { LitBadge } from "@/ui/LitBadge";
import { LitCard } from "@/ui/LitCard";
import { moments } from "@/ui/moments";
import { Swap } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { IconButton } from "@/ui/primitives/IconButton";
import { Text } from "@/ui/primitives/Text";
import { TextButton, type TextButtonProps } from "@/ui/primitives/TextButton";
import { displayFaceStyle } from "@/ui/textScale";
import { Section } from "./page";

const DIGITS = displayFaceStyle("display-numeral", 36);
const SLOT = 44;
const TARGET = { width: sizes.buttonSecondary, height: sizes.buttonSecondary };

/** Neighbors that are the same are one value on their wheel, so the hour turns only when it changes. */
const distinct = (values: string[]) => values.filter((value, i) => value !== values[i - 1]);

/** The time in the display face. Hour, minutes and AM or PM are each a wheel that turns to its next value. */
function Wheels({ start, at }: { start: number; at: number }) {
  const slots = leaveSlots(start);
  const parts = slots.map((slot) => leaveWords(slot, start).time.split(/[: ]/) as [string, string, string]);
  const [hours, , halves] = [0, 1, 2].map((part) => distinct(parts.map((words) => words[part] ?? ""))) as [string[], string[], string[]];
  const shown = Math.max(0, slots.indexOf(at));
  const [hour, , half] = parts[shown] ?? ["", "", ""];
  const digits = (value: string) => (
    <Text variant="body" tabular allowFontScaling={false} className="font-display font-extrabold" style={DIGITS}>
      {value}
    </Text>
  );
  return (
    <View className="flex-row items-center">
      <Roll values={hours} at={hours.indexOf(hour)} height={SLOT} className="items-end justify-center">
        {digits}
      </Roll>
      {digits(":")}
      <Roll values={parts.map(([, minutes]) => minutes)} at={shown} height={SLOT} className="justify-center">
        {digits}
      </Roll>
      <Roll values={halves} at={halves.indexOf(half)} height={SLOT} className="justify-center pl-1.5">
        {(value) => (
          <Text variant="control" allowFontScaling={false} className="font-semibold">
            {value}
          </Text>
        )}
      </Roll>
    </View>
  );
}

function Asking({
  start,
  now,
  from,
  was,
  onSet,
}: {
  start: number;
  now: number;
  from: number;
  was: number | null;
  onSet: (at: number) => void;
}) {
  const [picked, setPicked] = useState(from);
  const range = leaveRange(start, now);
  if (!range) return null;
  const at = clampLeave(picked, range);
  const words = leaveWords(at, start);
  const step = (by: number) => {
    const next = clampLeave(at + by, range);
    if (next === at) return;
    moments.selection();
    setPicked(next);
  };
  const button = (icon: typeof Minus, label: string, by: number, off: boolean, testID: string) => (
    <IconButton
      icon={icon}
      label={label}
      ring
      className={off ? "opacity-40" : undefined}
      style={TARGET}
      disabled={off}
      onPress={() => step(by)}
      testID={testID}
    />
  );
  const when = (ms: number) => istWhen(new Date(ms).toISOString());
  return (
    <>
      <View className="flex-row items-center gap-3">
        <LitBadge icon={DoorOpen} />
        <Text variant="title" className="flex-1" accessibilityRole="header">
          {copy.question}
        </Text>
      </View>
      {was === null ? null : (
        <Text variant="body" accessibilityLiveRegion="polite" testID="leave-moved">
          {copy.moved(when(was), when(start))}
        </Text>
      )}
      {/* One control to a screen reader, which swipes up and down on it. The two buttons are for the finger. */}
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={copy.control}
        accessibilityValue={{ text: copy.value(words) }}
        accessibilityActions={[
          { name: "increment", label: copy.later },
          { name: "decrement", label: copy.earlier },
        ]}
        onAccessibilityAction={({ nativeEvent }) => step(nativeEvent.actionName === "increment" ? LEAVE_STEP : -LEAVE_STEP)}
        testID="leave-time-control"
      >
        <View
          className="flex-row items-center justify-center gap-5"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {button(Minus, copy.earlier, -LEAVE_STEP, at <= range.earliest, "leave-earlier")}
          <View className="items-center">
            <Wheels start={start} at={at} />
            {words.day ? (
              <Text variant="meta" tabular className="text-muted">
                {words.day}
              </Text>
            ) : null}
          </View>
          {button(Plus, copy.later, LEAVE_STEP, at >= range.latest, "leave-later")}
        </View>
      </View>
      <Button variant="secondary" title={copy.action} onPress={() => onSet(at)} testID="leave-remind" />
    </>
  );
}

function Quiet(props: TextButtonProps) {
  return <TextButton className="px-0" style={{ minHeight: sizes.buttonSecondary }} {...props} />;
}

export interface LeaveTimeViewProps {
  card: LeaveCard | null;
  start: number;
  now: number;
  /** The phone will not remind them: the way to change that. Null when it will, or while we do not know. */
  silent?: { title: string; onPress: () => void } | null;
  /** The phone will remind them, but not to the minute. */
  late?: boolean;
  calendarFailed?: boolean;
  onSet: (at: number) => void;
  onRemove: () => void;
  onCalendar: () => void;
}

/** "When will you leave?" with one time to move, then the time as one line. Nothing when there is nothing to ask or show. */
export function LeaveTimeView({
  card,
  start,
  now,
  silent = null,
  late = false,
  calendarFailed = false,
  onSet,
  onRemove,
  onCalendar,
}: LeaveTimeViewProps) {
  const [changing, setChanging] = useState(false);
  const set = card?.kind === "set" ? card : null;
  // A small move to an earlier start can leave a set time later than any that is offered: then it can only be removed.
  const changeable = leaveRange(start, now) !== null;
  const shown = changing && changeable ? null : set;
  const state = !card ? "none" : shown ? "set" : "ask";
  const fresh = useTurned(state, "ask") && state === "set";
  return (
    <Swap on={state === "none"} testID="leave-time">
      {card ? (
        <Section>
          <LitCard on={state === "set"} className="p-4">
            <Swap on={`${state}${start}`} className={state === "set" ? "gap-1" : "gap-3.5"}>
              {shown ? (
                <>
                  <View className="flex-row items-center gap-3">
                    <LitBadge icon={DoorOpen} fresh={fresh} />
                    <Text variant="title" tabular className="flex-1" accessibilityLiveRegion={fresh ? "polite" : "none"}>
                      {copy.set(leaveWords(shown.at, start))}
                    </Text>
                  </View>
                  {silent ? (
                    <View className="mt-2">
                      <Text variant="meta" className="text-muted" accessibilityLiveRegion="polite">
                        {copy.silent}
                      </Text>
                      <Quiet title={silent.title} className="self-start px-0" onPress={silent.onPress} testID="leave-allow" />
                    </View>
                  ) : late ? (
                    <Text variant="meta" className="mt-2 text-muted">
                      {copy.late}
                    </Text>
                  ) : null}
                  <View className="flex-row flex-wrap gap-x-5">
                    {changeable ? (
                      <Quiet
                        title={copy.change}
                        accessibilityLabel={copy.changeLabel}
                        onPress={() => setChanging(true)}
                        testID="leave-change"
                      />
                    ) : null}
                    <Quiet title={copy.remove} accessibilityLabel={copy.removeLabel} onPress={onRemove} testID="leave-remove" />
                    <Quiet title={copy.calendar} onPress={onCalendar} testID="leave-calendar" />
                  </View>
                  {calendarFailed ? (
                    <Text variant="meta" className="text-muted" accessibilityLiveRegion="polite">
                      {copy.calendarFailed}
                    </Text>
                  ) : null}
                </>
              ) : (
                <Asking
                  start={start}
                  now={now}
                  from={set?.at ?? defaultLeave(start)}
                  was={card.kind === "ask" ? card.was : null}
                  onSet={(at) => {
                    setChanging(false);
                    onSet(at);
                  }}
                />
              )}
            </Swap>
          </LitCard>
        </Section>
      ) : null}
    </Swap>
  );
}

/** The card on live data: only for a signed-in member who plans to go. The time stays on this phone (`api/leaveTimes.ts`). */
export function LeaveTime({ event }: { event: ApiEventDetail }) {
  const { api, prefs } = useDeps();
  const enabled = useSessionState().status === "signed_in";
  const saves = useSaves().data;
  const alone = useQuery({ ...goingAloneQuery(api, event.id), enabled }).data;
  // An event has a booking page or a host to message, never both.
  const hosted = hostApp(event.ticket_url) !== null;
  const booking =
    useQuery({ ...bookingQuery(api, event.id), enabled: enabled && !hosted }).data ?? (hosted ? { state: "none" as const } : undefined);
  const rsvp = useQuery({ ...rsvpQuery(api, event.id), enabled: enabled && hosted }).data ?? (hosted ? undefined : { rsvp: null });
  const stored = readLeaveTimes(useSyncExternalStore(onLeaveTimes, () => leaveTimesText(prefs)))[event.id];
  const { permission, ask } = usePushPermission();
  const [asking, setAsking] = useState(false);
  const [calendarFailed, setCalendarFailed] = useState(false);
  // Often enough that a time which has just gone by is not offered.
  const now = useNow(5_000);

  const start = leaveStart(event, stored);
  // A time that is set stays up while a read is missing, as offline: the phone still holds its reminder.
  const planned = enabled && (hasPlan(event.id, { saves, alone, booking, rsvp }) ?? stored !== undefined);
  const card = planned && event.status !== "called_off" ? leaveCard(start, stored, now) : null;
  const track = (set: boolean) => telemetry(prefs).track("leave_time_set", { set });
  const allow = async () => {
    setAsking(true);
    await ask?.();
    setAsking(false);
  };

  return (
    <LeaveTimeView
      card={card}
      start={start ?? 0}
      now={now}
      silent={
        !permission || permission.status === "granted" || asking
          ? null
          : ask
            ? { title: settings.notifications.ask, onPress: () => void allow() }
            : { title: settings.notifications.openSettings, onPress: () => void Linking.openSettings() }
      }
      late={Platform.OS === "android" && permission?.status === "granted"}
      calendarFailed={calendarFailed}
      onSet={(at) => {
        if (start === null || at <= Date.now()) return;
        moments.saved();
        // Kept first: a no to the phone's question takes nothing away.
        setLeaveTime(prefs, event.id, { start, at });
        track(true);
        if (ask) void allow();
      }}
      onRemove={() => {
        moments.selection();
        setLeaveTime(prefs, event.id, null);
        track(false);
      }}
      onCalendar={() => {
        setCalendarFailed(false);
        Linking.openURL(calendarUrl(event, Platform.OS)).catch(() => setCalendarFailed(true));
      }}
    />
  );
}

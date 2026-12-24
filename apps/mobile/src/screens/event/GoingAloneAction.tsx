import { useMutation, useQuery } from "@tanstack/react-query";
import { PersonSimpleWalk } from "phosphor-react-native";
import { View } from "react-native";
import { telemetry } from "@/analytics";
import { type GoingAloneChange, goingAloneMutation, goingAloneQuery } from "@/api/goingAlone";
import { goingAlone as copy } from "@/copy/goingAlone";
import { useDeps } from "@/providers/AppProviders";
import { useSessionState } from "@/providers/hooks";
import { useTurned } from "@/ui/fx/useTurned";
import { LitBadge } from "@/ui/LitBadge";
import { LitCard } from "@/ui/LitCard";
import { moments } from "@/ui/moments";
import { FadeIn, Swap } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { Icon } from "@/ui/primitives/Icon";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";
import { ToggleRow } from "@/ui/ToggleRow";
import { Section } from "./page";

export interface GoingAloneActionViewProps {
  /** The public count, already 0 below the minimum (the server applies it). */
  count: number;
  /** The member's mark: null when not going alone, undefined when there is no control (signed out, not loaded). */
  mine: { tellHost: boolean } | null | undefined;
  /** The event has begun: no new mark is offered, an existing one can still be changed or taken back. */
  started: boolean;
  /** The last change did not save. */
  failed?: boolean;
  onChange: (change: GoingAloneChange) => void;
}

/** "N going alone through Turnout" and the member's own "I'm going alone" with its tell-the-host switch. Nothing when there is neither. */
export function GoingAloneActionView({ count, mine, started, failed = false, onChange }: GoingAloneActionViewProps) {
  const offer = mine === null && !started;
  const none = count === 0 && !offer && !mine;
  const state = mine ? "marked" : offer ? "offer" : "none";
  const fresh = useTurned(state, "offer") && state === "marked";
  return (
    <Swap on={none} testID="going-alone-action">
      {none ? null : (
        <Section>
          <LitCard on={!!mine} className="gap-3 p-4">
            <Swap on={count > 0}>
              {count > 0 ? (
                <View className="flex-row items-center gap-2" testID="going-alone-count">
                  <Icon icon={PersonSimpleWalk} size="sm" tone="muted" />
                  <Text variant="meta" className="flex-1 text-muted">
                    {copy.count(count)}
                  </Text>
                </View>
              ) : null}
            </Swap>
            {/* Keyed on the mark alone: a new tellHost must not draw the switch again under the finger. */}
            <Swap on={state} className="gap-3">
              {offer ? (
                <Button
                  variant="secondary"
                  icon={PersonSimpleWalk}
                  title={copy.action}
                  onPress={() => onChange({ going: true, tellHost: false })}
                />
              ) : mine ? (
                <>
                  <View className="flex-row items-center gap-3">
                    <LitBadge icon={PersonSimpleWalk} fresh={fresh} />
                    <Text variant="body" className="flex-1">
                      {copy.marked}
                    </Text>
                  </View>
                  <ToggleRow
                    className="-mx-4"
                    title={copy.tellHost}
                    sub={copy.tellHostSub}
                    value={mine.tellHost}
                    onValueChange={(tellHost) => onChange({ going: true, tellHost })}
                    testID="going-alone-tell-host"
                  />
                  <TextButton title={copy.undo} className="self-start px-0" onPress={() => onChange({ going: false, tellHost: false })} />
                </>
              ) : null}
            </Swap>
            {failed ? (
              <FadeIn>
                <Text variant="meta" className="text-muted" accessibilityLiveRegion="polite">
                  {copy.failed}
                </Text>
              </FadeIn>
            ) : null}
          </LitCard>
        </Section>
      )}
    </Swap>
  );
}

/** The going-alone block on live data, for the event page. Reads the member's mark only while signed in. */
export function GoingAloneAction({ eventId, count, started }: { eventId: string; count: number; started: boolean }) {
  const { api, queryClient, prefs } = useDeps();
  const { status } = useSessionState();
  const query = useQuery({ ...goingAloneQuery(api, eventId), enabled: status === "signed_in" });
  const change = useMutation(goingAloneMutation(api, queryClient, eventId));
  const mine = status === "signed_in" && query.data ? query.data.goingAlone : undefined;
  return (
    <GoingAloneActionView
      count={count}
      mine={mine}
      started={started}
      failed={change.isError}
      onChange={(next) => {
        if (next.going && !mine) moments.saved();
        else moments.selection();
        telemetry(prefs).track("going_alone_set", { event_id: eventId, going: next.going, tell_host: next.going && next.tellHost });
        change.mutate(next, { onError: () => moments.error() });
      }}
    />
  );
}

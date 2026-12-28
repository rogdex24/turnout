import { motion, sizes } from "@turnout/design-tokens";
import { type ComponentRef, useRef, useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { event } from "@/copy/event";
import type { ShareDraft, WrittenDraft } from "@/model/shareDrafts";
import { LiftSheet, useLiftFoot } from "@/ui/fx/LiftSheet";
import { moments } from "@/ui/moments";
import { Button } from "@/ui/primitives/Button";
import { Chip } from "@/ui/primitives/Chip";
import { Field } from "@/ui/primitives/Field";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";

const copy = event.send;
const WRITTEN = ["plan", "ask"] as const;
/** The most of the window the field takes while the keyboard is up. */
const TYPING_SHARE = 0.25;

export interface ShareSheetProps {
  drafts: Record<WrittenDraft, string>;
  /** The message as today's Share sends it. */
  link: string;
  /** The message that is on when the sheet opens. */
  first?: WrittenDraft;
  /** Hands the message to the phone's share menu. True when it went, and then the sheet goes too. */
  onSend: (draft: ShareDraft, message: string) => Promise<boolean>;
  onClose: () => void;
}

/** What goes out about an event, read and changed before it goes: the plan, a question for someone to come along, or just the link. */
export function ShareSheet({ drafts, link, first = "plan", onSend, onClose }: ShareSheetProps) {
  const { height } = useWindowDimensions();
  const foot = useLiftFoot();
  const [draft, setDraft] = useState<WrittenDraft>(first);
  const [edits, setEdits] = useState<Partial<Record<WrittenDraft, string>>>({});
  const [typing, setTyping] = useState(false);
  const [sending, setSending] = useState(false);
  /** The longest message so far: the field keeps its height, so the sheet does not jump between the two. */
  const [tallest, setTallest] = useState(0);
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  const shown = useSharedValue(1);
  const words = useAnimatedStyle(() => ({ opacity: shown.get() }));

  const text = edits[draft] ?? drafts[draft];
  const empty = text.trim() === "";
  const most = typing ? height * TYPING_SHARE : undefined;

  const pick = (next: WrittenDraft) => {
    if (next === draft) return;
    moments.selection();
    setDraft(next);
    shown.set(0);
    // A fade is not travel, so it plays with Reduce Motion too.
    shown.set(withTiming(1, { duration: motion.swapMs, reduceMotion: ReduceMotion.Never }));
  };
  const keepFieldInView = () => {
    if (typing) page.current?.scrollToEnd({ animated: false });
  };

  return (
    <LiftSheet short title={event.share} onClose={onClose} testID="share">
      {(leave) => {
        const send = async (which: ShareDraft, message: string) => {
          setSending(true);
          const went = await onSend(which, message);
          if (went) leave(onClose);
          else setSending(false);
        };
        return (
          <>
            <ScrollView
              ref={page}
              className="grow-0"
              contentContainerClassName="gap-3 px-5 pb-4 pt-3"
              bounces={false}
              keyboardShouldPersistTaps="handled"
              onLayout={keepFieldInView}
              onContentSizeChange={keepFieldInView}
            >
              <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup" accessibilityLabel={copy.choose}>
                {WRITTEN.map((which) => (
                  <Chip
                    key={which}
                    label={copy.draft[which]}
                    selected={which === draft}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: which === draft }}
                    onPress={() => pick(which)}
                    style={{ minHeight: sizes.buttonSecondary }}
                    testID={`share-${which}`}
                  />
                ))}
              </View>
              <Text variant="meta" className="text-stage-muted">
                {copy.hint}
              </Text>
              <Animated.View style={words}>
                <Field
                  label={copy.message}
                  hideLabel
                  multiline
                  value={text}
                  onChangeText={(next) => setEdits((all) => ({ ...all, [draft]: next }))}
                  error={empty ? copy.empty : null}
                  onFocus={() => setTyping(true)}
                  onBlur={() => setTyping(false)}
                  onContentSizeChange={(e) => {
                    const tall = e.nativeEvent.contentSize.height;
                    setTallest((before) => Math.max(before, tall));
                  }}
                  keyboardAppearance="dark"
                  inputStyle={{ minHeight: Math.min(tallest, most ?? tallest), maxHeight: most, textAlignVertical: "top" }}
                  testID="share-message"
                />
              </Animated.View>
            </ScrollView>
            <View className="flex-row items-center gap-2 border-t border-line pl-2 pr-5 pt-3" style={{ paddingBottom: foot }}>
              <TextButton
                title={copy.draft.link}
                disabled={sending}
                onPress={() => void send("link", link)}
                style={{ minHeight: sizes.buttonSecondary }}
                testID="share-link"
              />
              <View className="flex-1">
                <Button title={copy.action} disabled={empty} loading={sending} onPress={() => void send(draft, text)} testID="share-send" />
              </View>
            </View>
          </>
        );
      }}
    </LiftSheet>
  );
}

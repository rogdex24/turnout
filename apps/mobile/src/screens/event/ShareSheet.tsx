import { INVITE_NAME_MAX, inviteName } from "@turnout/contract/inviteLink";
import { motion, sizes } from "@turnout/design-tokens";
import { type ComponentRef, useRef, useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { event } from "@/copy/event";
import { inviteUrl } from "@/model/linking";
import { ASK_LANGUAGES, type AskLanguage, type ShareDraft, type ShareFacts, type WrittenDraft } from "@/model/shareDrafts";
import { LiftSheet, useLiftFoot } from "@/ui/fx/LiftSheet";
import { moments } from "@/ui/moments";
import { Button } from "@/ui/primitives/Button";
import { Chip } from "@/ui/primitives/Chip";
import { Field } from "@/ui/primitives/Field";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";

const copy = event.send;
const WRITTEN = ["plan", "ask"] as const;
/** The most of the window the message takes while the keyboard is up. */
const TYPING_SHARE = 0.25;

export interface ShareSheetProps {
  drafts: { plan: string; facts: ShareFacts };
  /** The message as today's Share sends it. */
  link: string;
  /** The sender's first name for an invite, when we have it. */
  from: string | null;
  /** What the question is written in as the sheet opens. */
  firstLanguage: AskLanguage;
  /** The person picked another language for it. */
  onLanguage: (language: AskLanguage) => void;
  /** Hands the message to the phone's share menu. True when we know it went, and then the sheet goes too. */
  onSend: (draft: ShareDraft, message: string, named: boolean, language: AskLanguage | null) => Promise<boolean>;
  /** Shows the page an invite's link opens. */
  onSee: (url: string) => void;
  onClose: () => void;
}

/** What goes out about an event, read and changed before it goes: the plan, a question for someone to come along, or just the link. */
export function ShareSheet({ drafts, link, from, firstLanguage, onLanguage, onSend, onSee, onClose }: ShareSheetProps) {
  const { height } = useWindowDimensions();
  const foot = useLiftFoot();
  const [draft, setDraft] = useState<WrittenDraft>("plan");
  const [language, setLanguage] = useState(firstLanguage);
  /** The plan or the question in one language. */
  const shownAs = draft === "ask" ? language : draft;
  /** What the person changed, each message by itself, so their words are there again when they come back to it. */
  const [edits, setEdits] = useState<Partial<Record<AskLanguage | "plan", string>>>({});
  /** What was typed in the name field. It goes with the sheet. */
  const [name, setName] = useState("");
  const [typing, setTyping] = useState<"name" | "message" | null>(null);
  const [sending, setSending] = useState(false);
  /** The longest message so far: the field keeps its height, so the sheet does not jump between the two. */
  const [tallest, setTallest] = useState(0);
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  /** Where the name field starts on the page of the sheet. */
  const nameTop = useRef(0);
  const shown = useSharedValue(1);
  const words = useAnimatedStyle(() => ({ opacity: shown.get() }));

  const { facts } = drafts;
  const linkFor = (typed: string) => {
    const to = inviteName(typed);
    return to === null ? facts.url : inviteUrl(facts.url, to, from);
  };
  const to = inviteName(name);
  const url = linkFor(name);
  const text = edits[shownAs] ?? (draft === "ask" ? copy.ask[language].write({ ...facts, url }, to) : drafts.plan);
  const empty = text.trim() === "";
  const most = typing ? height * TYPING_SHARE : undefined;

  const left = (field: "name" | "message") => setTyping((now) => (now === field ? null : now));
  /** A question the person has changed keeps their words: only the link in it follows the name, and one they took out stays out. */
  const rename = (next: string) => {
    setName(next);
    setEdits((all) => {
      const renamed = { ...all };
      for (const key of ASK_LANGUAGES) if (all[key] !== undefined) renamed[key] = all[key].split(url).join(linkFor(next));
      return renamed;
    });
  };
  const speak = (next: AskLanguage) => {
    if (next === language) return;
    moments.selection();
    setLanguage(next);
    onLanguage(next);
  };
  const pick = (next: WrittenDraft) => {
    if (next === draft) return;
    moments.selection();
    setDraft(next);
    // The name field may leave with the message it belongs to, and then it tells of no blur.
    left("name");
    shown.set(0);
    // A fade is not travel, so it plays with Reduce Motion too.
    shown.set(withTiming(1, { duration: motion.swapMs, reduceMotion: ReduceMotion.Never }));
  };
  const keepFieldInView = () => {
    if (typing === "message") page.current?.scrollToEnd({ animated: false });
    if (typing === "name") page.current?.scrollTo({ y: nameTop.current, animated: false });
  };

  return (
    <LiftSheet short title={event.share} onClose={onClose} testID="share">
      {(leave) => {
        const send = async (which: ShareDraft, message: string) => {
          setSending(true);
          const went = await onSend(
            which,
            message,
            which === "ask" && to !== null && message.includes(url),
            which === "ask" ? language : null,
          );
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
              <Animated.View
                className="gap-3"
                style={words}
                onLayout={(e) => {
                  nameTop.current = e.nativeEvent.layout.y;
                }}
              >
                {draft === "ask" ? (
                  <View>
                    <Field
                      label={copy.name}
                      help={to === null ? copy.nameHint : copy.nameKept}
                      error={to === null && name.trim() !== "" ? copy.nameRefused : null}
                      value={name}
                      onChangeText={rename}
                      onFocus={() => setTyping("name")}
                      onBlur={() => left("name")}
                      maxLength={INVITE_NAME_MAX}
                      singleLine
                      autoCapitalize="words"
                      autoCorrect={false}
                      autoComplete="off"
                      textContentType="none"
                      importantForAutofill="no"
                      returnKeyType="done"
                      keyboardAppearance="dark"
                      testID="share-name"
                    />
                    {to === null ? null : (
                      <TextButton title={copy.seeInvite} onPress={() => onSee(url)} className="self-start" testID="share-see-invite" />
                    )}
                  </View>
                ) : null}
                {draft === "ask" ? (
                  <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup" accessibilityLabel={copy.language}>
                    {ASK_LANGUAGES.map((each) => (
                      <Chip
                        key={each}
                        label={copy.ask[each].label}
                        selected={each === language}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: each === language }}
                        onPress={() => speak(each)}
                        style={{ minHeight: sizes.buttonSecondary }}
                        testID={`share-in-${each}`}
                      />
                    ))}
                  </View>
                ) : null}
                <Field
                  label={copy.message}
                  hideLabel
                  multiline
                  value={text}
                  onChangeText={(next) => setEdits((all) => ({ ...all, [shownAs]: next }))}
                  error={empty ? copy.empty : null}
                  onFocus={() => setTyping("message")}
                  onBlur={() => left("message")}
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

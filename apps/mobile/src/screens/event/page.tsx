import { type ComponentRef, createContext, type ReactNode, type RefObject, use, useEffect, useRef } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { ArrivalContext } from "@/ui/LitBadge";

type ViewRef = RefObject<ComponentRef<typeof View> | null>;

interface EventPageLight {
  scroll: SharedValue<number>;
  /** The scroll has come to the end of the page. */
  ended: SharedValue<boolean>;
  /** What scrolls, or the part of it these sections stand in. Their places are measured from its top. */
  content: ViewRef;
  /** Where that part begins in what scrolls, null until it is laid out. Left out where `content` is the whole of it. */
  origin?: SharedValue<number | null>;
  /** Sends a ripple of the light over the whole page, from where the finger last touched it. */
  wash: () => void;
}

/** What the parts of the event page share. Null for a part drawn on its own, in a story or a test: it is then still. */
export const EventPageContext = createContext<EventPageLight | null>(null);

export interface SectionProps {
  children: ReactNode;
  className?: string;
  testID?: string;
}

/** One section of the page: it comes up when it comes on screen, once. The ones on screen from the start follow each other down the page. */
export function Section(props: SectionProps) {
  const page = use(EventPageContext);
  return page ? <Arriving {...props} page={page} /> : <View {...props} />;
}

/**
 * An `onLayout` that tells where a view stands on the page: its top and its foot, from the top of what scrolls. `measureLayout` and not
 * `measureInWindow`: that one counts the transform a section waits in, which puts it 70 dp too low. The page itself, which
 * stands outside the context, hands in what scrolls.
 */
export function usePlace(view: ViewRef, on: (top: number, foot: number) => void, scrolls?: ViewRef): () => void {
  const page = use(EventPageContext);
  const content = scrolls ?? page?.content;
  return () => {
    if (content?.current) view.current?.measureLayout(content.current, (_x, top, _width, height) => on(top, top + height));
  };
}

const ARRIVE_MS = 680;
/** From the top of the window to its foot, the start of a section waits this much longer. Short, so the ticket is up as the page lands. */
const DOWN_MS = 90;
/** Half lit, so a phone that stalls as the page lands never leaves it dark, and a screen reader finds the ones below the fold. */
const WAITING = 0.5;

function Arriving({ children, className, testID, page }: SectionProps & { page: EventPageLight }) {
  const { scroll, ended, origin } = page;
  const still = useReducedMotion();
  const { height } = useWindowDimensions();
  const top = useSharedValue<number | null>(null);
  const arrive = useSharedValue(0);
  const view = useRef<ComponentRef<typeof View>>(null);
  const onLayout = usePlace(view, (at) => top.set(at));
  useAnimatedReaction(
    // At the end of the page all is seen: the last line may stand below the mark with no scroll left to bring it up.
    () => {
      const from = origin ? origin.get() : 0;
      const at = top.get();
      return at !== null && from !== null && (ended.get() || from + at < scroll.get() + height * 0.94);
    },
    (seen, before) => {
      if (!seen || before || arrive.get() > 0) return;
      const down = Math.max(0, Math.min(1, ((origin?.get() ?? 0) + (top.get() ?? 0) - scroll.get()) / height));
      const timing = { duration: ARRIVE_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never };
      arrive.set(withDelay(still ? 0 : down * DOWN_MS, withTiming(1, timing), ReduceMotion.Never));
    },
  );
  const style = useAnimatedStyle(() => {
    const at = arrive.get();
    const opacity = WAITING + (1 - WAITING) * Math.min(1, at * 6);
    if (still) return { opacity };
    const away = (1 - at) ** 3;
    return { opacity, transform: [{ translateY: away * 32 }, { scale: 1 - away * 0.02 }] };
  });
  return (
    <ArrivalContext value={arrive}>
      <Animated.View ref={view} className={className} testID={testID} onLayout={onLayout} style={style}>
        {children}
      </Animated.View>
    </ArrivalContext>
  );
}

/** Calls the page's ripple once when `on` is true from the first draw: the answer the person just gave. */
export function useWash(on: boolean): void {
  const wash = use(EventPageContext)?.wash;
  const played = useRef(false);
  useEffect(() => {
    if (!on || played.current) return;
    played.current = true;
    wash?.();
  }, [on, wash]);
}

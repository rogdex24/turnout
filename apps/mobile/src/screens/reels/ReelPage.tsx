import type { Reel } from "@turnout/contract/app/reels";
import { CaretLeft, Heart } from "phosphor-react-native";
import { type ComponentType, useEffect, useRef, useState } from "react";
import { Platform, ScrollView, type ScrollViewInstance, View } from "react-native";
import { SafeAreaView as TabSafeArea } from "react-native-screens/experimental";
import { reels } from "@/copy/reels";
import { istWhen } from "@/model/planTime";
import { Icon } from "@/ui/primitives/Icon";
import { IconButton } from "@/ui/primitives/IconButton";
import { Text } from "@/ui/primitives/Text";
import { InstagramEmbed } from "./InstagramEmbed";

export interface ShowPageProps {
  publicId: string;
  onBack: () => void;
}

export interface ReelPageProps {
  reel: Reel;
  width: number;
  height: number;
  /** The reel on screen. */
  active: boolean;
  /** Within one reel of the screen. */
  near: boolean;
  onToggleSave: (reel: Reel) => void;
  /** The show's page, drawn beside the reel: swiping left brings it in. It gets a way back to the reel. */
  ShowPage: ComponentType<ShowPageProps>;
}

/**
 * One reel, one screen tall, with the show it is about one swipe to the left. The reel and the show's page are two pages of a
 * sideways pager, so the swipe follows the finger and a swipe right (or the show's back button) returns to the reel.
 */
export function ReelPage({ reel, width, height, active, near, onToggleSave, ShowPage }: ReelPageProps) {
  const pager = useRef<ScrollViewInstance>(null);
  // Which reel the show is open for: a recycled page that now holds another reel reads as closed without a reset.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const showOpen = openFor === reel.id;
  const when = istWhen(reel.startsAt);

  // The list recycles pages: a page that now holds another reel starts on the video again.
  useEffect(() => {
    if (reel.id) pager.current?.scrollTo({ x: 0, animated: false });
  }, [reel.id]);

  const back = () => {
    pager.current?.scrollTo({ x: 0, animated: true });
    setOpenFor(null);
  };

  return (
    <ScrollView
      ref={pager}
      horizontal
      pagingEnabled
      bounces={false}
      showsHorizontalScrollIndicator={false}
      onMomentumScrollEnd={(event) => setOpenFor(event.nativeEvent.contentOffset.x > width / 2 ? reel.id : null)}
      style={{ width, height }}
      testID="reel-page"
    >
      <View style={{ width, height }} className="bg-marquee">
        {/* Native tabs inset only the first scroll view for the bars; this page takes the status bar and, on iOS, the tab bar itself. */}
        <TabSafeArea edges={{ top: true, bottom: Platform.OS === "ios" }} style={{ flex: 1 }}>
          <InstagramEmbed shortcode={reel.shortcode} active={active && !showOpen} near={near} />
          <View className="flex-row items-center gap-3 px-4 py-3">
            <View className="min-w-0 flex-1" accessible accessibilityLabel={reels.about(reel.showTitle, when)}>
              <Text variant="title" className="text-on-photo" numberOfLines={2}>
                {reel.showTitle}
              </Text>
              <Text variant="meta" tabular className="text-on-photo">
                {when}
              </Text>
              <View className="flex-row items-center gap-1 pt-1" importantForAccessibility="no-hide-descendants">
                <Icon icon={CaretLeft} size="sm" tone="onPhoto" />
                <Text variant="label" className="text-on-photo">
                  {reels.swipeHint}
                </Text>
              </View>
            </View>
            <IconButton
              icon={Heart}
              weight={reel.saved ? "fill" : "regular"}
              label={reel.saved ? reels.saved : reels.save}
              accessibilityState={{ selected: reel.saved }}
              onPhoto
              onPress={() => onToggleSave(reel)}
              testID="reel-save"
            />
          </View>
        </TabSafeArea>
      </View>
      <View style={{ width, height }} className="bg-bg" testID="reel-show">
        {active || showOpen ? <ShowPage publicId={reel.showId} onBack={back} /> : null}
      </View>
    </ScrollView>
  );
}

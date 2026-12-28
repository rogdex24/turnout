import { colors, displayFaces, gutter, motion, spacing } from "@turnout/design-tokens";
import { Image } from "expo-image";
import { type ComponentProps, useContext, useState } from "react";
import { type LayoutChangeEvent, useWindowDimensions, View } from "react-native";
import Animated from "react-native-reanimated";
import { common } from "@/copy/common";
import { CategoryIcon } from "./CategoryIcon";
import { cn } from "./cn";
import { fade } from "./fx/light";
import { PosterArt, PosterRim } from "./PosterArt";
import { Text } from "./primitives/Text";
import { fitDisplaySize, scaledMetrics, TextScaleContext, useFontScale } from "./textScale";

/** Poster box heights in dp from the design spec section 3. The box never changes with the image or the text, so the list does not shift as images arrive. */
export const POSTER_HEIGHT = { featured: 180, tile: 196, hero: 336, thumb: 40 } as const;
/** The line under the title stops growing here, so the fixed box keeps room for the title at the largest text size. */
const SUB_LINE_MAX_SCALE = 1.3;
/** The most lines the title may take before the type shrinks. A narrow tile shrinks further, and takes more lines, before it cuts a title. */
const TITLE_LINES = { featured: 3, tile: 5, hero: 4 } as const;
const TILE_MIN = 20;

/** A photo that comes over the network fades in over its tone. One the phone already has is drawn at once. */
const PHOTO_FADE = { duration: motion.swapMs, skipOnCacheHit: "all" } as const;

/** What the words stand on: clear above them, then the stage. It begins above the first line, so its edge is never seen. */
const { stage } = colors.dark;
const FADE_ABOVE = 56;
const FOOT = `linear-gradient(180deg, ${fade(stage, 0)}, ${fade(stage, 0.5)} ${FADE_ABOVE}px, ${fade(stage, 0.82)})`;

/** The foot of the event page's poster, kept clear of its photo for the title. A 16:9 picture as wide as the phone just fits above it. */
export const HERO_FOOT = 132;
const FILL = { position: "absolute", top: 0, right: 0, left: 0 } as const;

/** A photo as its host made it: the whole of it, over a dark blurred copy that fills the box. `cover` is a view of a place, which fills the box itself. */
function Photo({ uri, foot, cover, onError }: { uri: string; foot: number; cover: boolean; onError?: () => void }) {
  const shared = {
    source: { uri },
    // A recycled list row clears the last event's photo at once instead of showing it until the new one loads.
    recyclingKey: uri,
    transition: PHOTO_FADE,
    accessible: false,
  } as const;
  if (cover) return <Image {...shared} contentFit="cover" onError={onError} style={{ ...FILL, bottom: 0 }} testID="poster-photo" />;
  return (
    <View className="absolute inset-0">
      <Image {...shared} contentFit="cover" blurRadius={24} style={{ ...FILL, bottom: 0, opacity: 0.45 }} />
      <Image {...shared} contentFit="contain" onError={onError} style={{ ...FILL, bottom: foot }} testID="poster-photo" />
    </View>
  );
}

/** An event's photo, until it fails to load: then null, and the drawn poster and its title come back. */
export function usePhoto(url: string | null): { photo: string | null; onPhotoError: () => void } {
  const [failed, setFailed] = useState<string | null>(null);
  return { photo: url === failed ? null : url, onPhotoError: () => setFailed(url) };
}

export type PosterVariant = keyof typeof POSTER_HEIGHT;

export function categoryLine(category: string): string {
  return category === "comedy" || category === "music" || category === "theatre" ? common.categories[category] : common.categories.other;
}

export interface PosterProps {
  variant: PosterVariant;
  title: string;
  category: string;
  /** The line under the title, in Inter. The category's name by default. */
  subLine?: string;
  /**
   * Most events have none: the box is then drawn on its category's ground (PosterArt), with the title. A photo is shown whole and nothing
   * is printed on it: a card says the title under the box, and the event page at its foot, below the picture.
   */
  imageUrl?: string | null;
  /** The photo is a view with no words in it: it is cropped to fill the box. */
  cover?: boolean;
  /** The photo would not load. `usePhoto` then leaves it out, so the drawn poster takes its place. */
  onPhotoError?: () => void;
  /** The event page only: animated styles that move the art and the words apart, and the room the buttons over it take at the top. */
  moving?: Record<"art" | "words", ComponentProps<typeof Animated.View>["style"]> & { below: number };
  className?: string;
}

/** The poster: a fixed box with the event's photo, or art on its category's ground with the title in the display face. */
export function Poster({
  variant,
  title,
  category,
  subLine,
  imageUrl = null,
  cover = false,
  onPhotoError,
  moving,
  className,
}: PosterProps) {
  const window = useWindowDimensions();
  const fontScale = useFontScale();
  const forcedScale = useContext(TextScaleContext);
  const [measured, setMeasured] = useState<number | null>(null);
  const height = POSTER_HEIGHT[variant];
  const onLayout = (event: LayoutChangeEvent) => setMeasured(event.nativeEvent.layout.width);

  if (variant === "thumb") {
    return (
      <View
        className={cn("items-center justify-center overflow-hidden rounded-field bg-stage-raised", className)}
        style={{ width: height, height }}
      >
        <PosterArt title={title} category={category} height={height} />
        <CategoryIcon category={category} size="sm" tone="onPhoto" />
      </View>
    );
  }

  const width = (measured ?? window.width - 2 * gutter.page) - 2 * gutter.page; // the box less the title's own side padding
  // The title sits above the category line, which grows with the text size, inside the scrim's padding (pt-3, mt-1, pb-4).
  const underPhoto = variant === "hero" && imageUrl !== null;
  const titleHeight =
    (underPhoto ? HERO_FOOT : height - (moving?.below ?? 0)) -
    spacing[3] -
    spacing[1] -
    spacing[4] -
    scaledMetrics("meta", Math.min(fontScale, SUB_LINE_MAX_SCALE)).lineHeight;
  const size = fitDisplaySize(
    title,
    width,
    "display-poster",
    TITLE_LINES[variant],
    titleHeight,
    variant === "tile" || underPhoto ? TILE_MIN : undefined,
  );
  const radius = cn(variant === "featured" ? "rounded-featured" : "rounded-card", className);
  const printed = imageUrl === null || variant === "hero";
  const art = imageUrl ? (
    <Photo uri={imageUrl} foot={underPhoto ? HERO_FOOT : 0} cover={cover} onError={onPhotoError} />
  ) : (
    <PosterArt title={title} category={category} height={height} />
  );
  const words = (
    <>
      <Text
        variant="body"
        allowFontScaling={false}
        numberOfLines={TITLE_LINES[variant]}
        className="font-display font-extrabold uppercase text-on-photo"
        style={{ fontSize: size, lineHeight: size * displayFaces["display-poster"].lineHeightRatio }}
      >
        {title}
      </Text>
      {/* A story or test that forces a text size sets it by context, which the prop below does not reach. */}
      <TextScaleContext value={forcedScale === null ? null : Math.min(forcedScale, SUB_LINE_MAX_SCALE)}>
        <Text variant="meta" maxFontSizeMultiplier={SUB_LINE_MAX_SCALE} className="mt-1 font-medium text-on-photo" numberOfLines={1}>
          {subLine ?? categoryLine(category)}
        </Text>
      </TextScaleContext>
    </>
  );
  return (
    <View
      accessible
      accessibilityLabel={`${title}, ${subLine ?? categoryLine(category)}`}
      onLayout={onLayout}
      className={cn("justify-end overflow-hidden bg-stage-raised", radius)}
      style={{ height }}
    >
      {moving ? (
        <Animated.View className="absolute inset-0" style={moving.art}>
          {art}
        </Animated.View>
      ) : (
        art
      )}
      {printed ? (
        <View className="px-4 pb-4 pt-3" accessible={false}>
          <View className="absolute inset-x-0 bottom-0" style={{ top: 12 - FADE_ABOVE, backgroundImage: FOOT }} />
          {moving ? <Animated.View style={moving.words}>{words}</Animated.View> : words}
        </View>
      ) : null}
      {variant === "hero" ? null : <PosterRim className={radius} />}
    </View>
  );
}

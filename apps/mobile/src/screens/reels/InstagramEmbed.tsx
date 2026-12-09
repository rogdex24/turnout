import { useEffect, useRef } from "react";
import { ActivityIndicator, Linking, Pressable, View } from "react-native";
import { WebView } from "react-native-webview";
import { reels } from "@/copy/reels";
import { safeWebUrl } from "@/model/externalLink";
import { useColors } from "@/ui/theme";

export interface InstagramEmbedProps {
  shortcode: string;
  /** On screen: it may play. Off screen it is paused, so two reels never play at once. */
  active: boolean;
  /** Within one page of the screen: the embed is loaded, so the next swipe starts at once. Further away nothing is loaded. */
  near: boolean;
}

const embedUrl = (shortcode: string) => `https://www.instagram.com/reel/${shortcode}/embed/`;

/**
 * Runs once the embed page has loaded. It keeps only the video, centred on the stage, and defines `__reelApply`, which plays or
 * pauses the video as `__reelWant` says. Instagram adds the video after its own script runs, so it retries until the video exists.
 */
const setup = (stage: string) => `(function () {
  var css = document.createElement('style');
  css.textContent = 'html, body, .Embed { background: ${stage} !important; margin: 0; }'
    + '.Header, .HoverCard, .Feedback, .SocialProof, .Footer, .Caption { display: none !important; }'
    + '.Embed { min-height: 100vh; display: flex; flex-direction: column; justify-content: center; border: 0 !important; }';
  document.head.appendChild(css);
  window.__reelWant = window.__reelWant || 'pause';
  window.__reelApply = function () {
    var video = document.querySelector('video');
    if (!video) return false;
    // A reel loops, so Instagram's "Watch again" end card never covers it.
    video.loop = true;
    if (window.__reelWant === 'play') video.play().catch(function () {}); else video.pause();
    return true;
  };
  var tries = 0;
  var timer = setInterval(function () { if (window.__reelApply() || ++tries > 40) clearInterval(timer); }, 250);
})(); true;`;

const want = (state: "play" | "pause") => `window.__reelWant = '${state}'; if (window.__reelApply) window.__reelApply(); true;`;
const TOGGLE = "window.__reelWant = window.__reelWant === 'play' ? 'pause' : 'play'; if (window.__reelApply) window.__reelApply(); true;";

/**
 * One reel through Instagram's own embed page. The video stays on Instagram: the app keeps only the shortcode. A clear layer over
 * the page takes every touch, so a swipe always moves the reels (Android's WebView would keep a sideways swipe) and a tap plays or
 * pauses, as in other reel apps.
 */
export function InstagramEmbed({ shortcode, active, near }: InstagramEmbedProps) {
  const colors = useColors();
  // The package's class defaults its extra props to `undefined`, which makes every prop `never`: name `object` instead.
  const web = useRef<WebView<object>>(null);
  const url = embedUrl(shortcode);

  useEffect(() => {
    web.current?.injectJavaScript(want(active ? "play" : "pause"));
  }, [active]);

  if (!near) return <View className="flex-1" />;
  return (
    <View className="flex-1">
      <WebView<object>
        ref={web}
        source={{ uri: url }}
        style={{ flex: 1, backgroundColor: colors.marquee }}
        containerStyle={{ backgroundColor: colors.marquee }}
        injectedJavaScript={setup(colors.marquee)}
        // iOS runs `injectedJavaScript` only while messaging is on, and an `onMessage` handler is what turns it on.
        onMessage={() => undefined}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        allowsFullscreenVideo={false}
        scrollEnabled={false}
        bounces={false}
        setSupportMultipleWindows={false}
        startInLoadingState
        renderLoading={() => (
          <View className="absolute inset-0 items-center justify-center bg-marquee">
            <ActivityIndicator color={colors.onPhoto} />
          </View>
        )}
        onLoadEnd={() => web.current?.injectJavaScript(want(active ? "play" : "pause"))}
        onShouldStartLoadWithRequest={(request) => {
          if (request.url.startsWith(url) || request.url === "about:blank" || !request.isTopFrame) return true;
          const safe = safeWebUrl(request.url);
          if (safe) void Linking.openURL(safe).catch(() => undefined);
          return false;
        }}
        testID="reel-embed"
      />
      <Pressable
        className="absolute inset-0"
        accessibilityRole="button"
        accessibilityLabel={reels.video}
        accessibilityHint={reels.playPause}
        onPress={() => web.current?.injectJavaScript(TOGGLE)}
        testID="reel-video"
      />
    </View>
  );
}

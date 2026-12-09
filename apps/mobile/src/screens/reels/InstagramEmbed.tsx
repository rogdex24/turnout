import { useEffect, useRef } from "react";
import { ActivityIndicator, Linking, View } from "react-native";
import { WebView } from "react-native-webview";
import { safeWebUrl } from "@/model/externalLink";
import { useColors } from "@/ui/theme";

export interface InstagramEmbedProps {
  shortcode: string;
  /** Plays while true: the reel is on screen and not paused by a tap. Otherwise it is paused, so two reels never play at once. */
  active: boolean;
  /** Within one page of the screen: the embed is loaded, so the next swipe starts at once. Further away nothing is loaded. */
  near: boolean;
}

const embedUrl = (shortcode: string) => `https://www.instagram.com/reel/${shortcode}/embed/`;

/**
 * Runs once the embed page has loaded. It lays the video over the whole page, cropped to cover it, which also hides
 * Instagram's header, play button and end card under it, and defines `__reelApply`, which plays or pauses the video as
 * `__reelWant` says. Instagram adds the video after its own script runs, so it retries until the video exists. A reel that is
 * not on screen plays once, muted, and stops on its first frame: the video is then buffered, so the swipe to it starts at once.
 */
const setup = (stage: string) => `(function () {
  var css = document.createElement('style');
  css.textContent = 'html, body { background: ${stage} !important; margin: 0; overflow: hidden !important; }'
    + 'video { position: fixed !important; top: 0 !important; left: 0 !important; width: 100vw !important; height: 100vh !important;'
    + ' object-fit: cover !important; z-index: 2147483647 !important; background: ${stage} !important; }';
  document.head.appendChild(css);
  window.__reelWant = window.__reelWant || 'pause';
  window.__reelApply = function () {
    var video = document.querySelector('video');
    if (!video) return false;
    // A reel loops, so Instagram's "Watch again" end card never comes up.
    video.loop = true;
    if (window.__reelWant === 'play') {
      // A reel that has played is buffered: pausing it later keeps its place.
      window.__reelPrimed = true;
      video.play().catch(function () {});
    } else if (!window.__reelPrimed) {
      window.__reelPrimed = true;
      var muted = video.muted;
      video.muted = true;
      video.preload = 'auto';
      video.play().then(function () {
        if (window.__reelWant !== 'play') { video.pause(); video.currentTime = 0; }
        video.muted = muted;
      }, function () { video.muted = muted; });
    } else {
      video.pause();
    }
    return true;
  };
  var tries = 0;
  var timer = setInterval(function () { if (window.__reelApply() || ++tries > 40) clearInterval(timer); }, 250);
})(); true;`;

const want = (state: "play" | "pause") => `window.__reelWant = '${state}'; if (window.__reelApply) window.__reelApply(); true;`;

/**
 * One reel through Instagram's own embed page. The video stays on Instagram: the app keeps only the shortcode. The page takes no
 * touch: the reel page lays a clear layer over it, so a swipe always moves the reels (Android's WebView would keep a sideways swipe).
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
    <View className="flex-1" pointerEvents="none">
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
    </View>
  );
}

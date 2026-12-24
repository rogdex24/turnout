import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";
import { mayLoadInEmbed, readEmbedMessage, reelEmbedUrl } from "@/model/reelEmbed";
import { useColors } from "@/ui/theme";

export interface InstagramEmbedProps {
  shortcode: string;
  /** Plays while true: the reel is on screen and not paused by a tap. Otherwise it is paused, so two reels never play at once. */
  active: boolean;
  /** While not active, buffer the video: play it once, muted, and stop on its first frame, so the swipe to it starts at once. */
  prime: boolean;
  /** The embed cannot play: an HTTP or network error, the script's error, or no first frame within `EMBED_DEADLINE_MS` while active. */
  onFail: () => void;
  /** The video began to move while `active`, or it stopped. */
  onRunning: (running: boolean) => void;
  /** The page's renderer died (memory pressure or a crash). The reel page mounts a new embed. */
  onGone: () => void;
  /** What stands over the page until the video has a frame. */
  cover: (ready: boolean) => ReactNode;
}

/** How long the reel on screen may go without a first frame before the app offers the fallback (DESIGN.md, Reels). */
export const EMBED_DEADLINE_MS = 8000;

/**
 * Runs once the embed page has loaded. It lays the video over the whole page, cropped to cover it, which also hides Instagram's
 * header, play button and end card under it, and defines `__reelApply`, which plays or pauses the video as `__reelWant` says and
 * buffers it when `__reelPrime` is set. Instagram adds the video after its own script runs and may replace it, so a mutation
 * observer applies the current wish to each new video. It posts `ready` when the video has a frame, `playing` when it plays,
 * `stopped` when it pauses or waits for more of the video to load, and `error` when a play is refused for any reason but an
 * interrupting pause.
 */
const setup = (stage: string) => `(function () {
  var css = document.createElement('style');
  css.textContent = 'html, body { background: ${stage} !important; margin: 0; overflow: hidden !important; }'
    + 'video { position: fixed !important; top: 0 !important; left: 0 !important; width: 100vw !important; height: 100vh !important;'
    + ' object-fit: cover !important; z-index: 2147483647 !important; background: ${stage} !important; }';
  document.head.appendChild(css);
  var post = function (message) { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(message); };
  var refused = function (error) { if (!error || error.name !== 'AbortError') post('error'); };
  var bound = null;
  window.__reelWant = window.__reelWant || 'pause';
  window.__reelApply = function () {
    var video = document.querySelector('video');
    if (!video) return false;
    if (video !== bound) {
      bound = video;
      window.__reelPrimed = false;
      // A reel loops, so Instagram's "Watch again" end card never comes up.
      video.loop = true;
      video.addEventListener('loadeddata', function () { post('ready'); });
      video.addEventListener('playing', function () { post('playing'); });
      video.addEventListener('waiting', function () { post('stopped'); });
      video.addEventListener('pause', function () { post('stopped'); });
      if (video.readyState >= 2) post('ready');
    }
    if (window.__reelWant === 'play') {
      // A reel that has played is buffered: pausing it later keeps its place.
      window.__reelPrimed = true;
      video.play().catch(refused);
    } else if (window.__reelPrime && !window.__reelPrimed) {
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
  new MutationObserver(function () {
    var video = document.querySelector('video');
    if (video && video !== bound) window.__reelApply();
  }).observe(document.documentElement, { childList: true, subtree: true });
  window.__reelApply();
})(); true;`;

const want = (active: boolean, prime: boolean) =>
  `window.__reelWant = '${active ? "play" : "pause"}'; window.__reelPrime = ${prime}; if (window.__reelApply) window.__reelApply(); true;`;

/**
 * One reel through Instagram's own embed page. The video stays on Instagram: the app keeps only the shortcode. The page takes no
 * touch: the reel page lays a clear layer over it, so a swipe always moves the reels (Android's WebView would keep a sideways
 * swipe). The page never leaves the embed: every other navigation is stopped, and Instagram opens only from the reel page's button.
 */
export function InstagramEmbed({ shortcode, active, prime, onFail, onRunning, onGone, cover }: InstagramEmbedProps) {
  const colors = useColors();
  // The package's class defaults its extra props to `undefined`, which makes every prop `never`: name `object` instead.
  const web = useRef<WebView<object>>(null);
  const [ready, setReady] = useState(false);
  const fail = useEffectEvent(onFail);
  // Buffering plays the video too, so only what plays while active counts, and each start is heard anew.
  const [running, setRunning] = useState(false);
  if (!active && running) setRunning(false);
  useEffect(() => {
    if (!running) return;
    onRunning(true);
    return () => onRunning(false);
  }, [running, onRunning]);

  useEffect(() => {
    web.current?.injectJavaScript(want(active, prime));
  }, [active, prime]);

  // The reel on screen that shows no frame in time is broken (a login wall, a removed post, a rate limit): offer the fallback.
  useEffect(() => {
    if (!active || ready) return;
    const timer = setTimeout(fail, EMBED_DEADLINE_MS);
    return () => clearTimeout(timer);
  }, [active, ready]);

  return (
    <View className="flex-1" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <WebView<object>
        ref={web}
        source={{ uri: reelEmbedUrl(shortcode) }}
        style={{ flex: 1, backgroundColor: colors.marquee }}
        containerStyle={{ backgroundColor: colors.marquee }}
        injectedJavaScript={setup(colors.marquee)}
        onMessage={(event) => {
          const message = readEmbedMessage(event.nativeEvent, shortcode);
          if (message === "playing" && active) setRunning(true);
          else if (message === "stopped") setRunning(false);
          if (message === "ready" || message === "playing") setReady(true);
          else if (message === "error") onFail();
        }}
        onError={onFail}
        onHttpError={onFail}
        onRenderProcessGone={onGone}
        onContentProcessDidTerminate={onGone}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        allowsFullscreenVideo={false}
        scrollEnabled={false}
        bounces={false}
        setSupportMultipleWindows={false}
        thirdPartyCookiesEnabled={false}
        sharedCookiesEnabled={false}
        // Every origin passes the package's own check, which would open a refused origin in the browser by itself; the
        // callback below is the only judge, and it never opens anything.
        originWhitelist={["*"]}
        onShouldStartLoadWithRequest={(request) => mayLoadInEmbed(request, shortcode)}
        startInLoadingState
        renderLoading={() => <View className="absolute inset-0 bg-marquee" />}
        onLoadEnd={() => web.current?.injectJavaScript(want(active, prime))}
        testID="reel-embed"
      />
      {cover(ready)}
    </View>
  );
}

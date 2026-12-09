import { useEffect, useRef } from "react";
import { ActivityIndicator, Linking, View } from "react-native";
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

// Instagram draws the player in the page; these only start or stop the video it already has.
const PLAY = "document.querySelectorAll('video').forEach(function (v) { v.play().catch(function () {}); }); true;";
const PAUSE = "document.querySelectorAll('video').forEach(function (v) { v.pause(); }); true;";

/**
 * One reel through Instagram's own embed page. The video stays on Instagram: the app keeps only the shortcode. A tap that leaves the
 * embed (the account, "View on Instagram") opens outside the app instead of inside this frame.
 */
export function InstagramEmbed({ shortcode, active, near }: InstagramEmbedProps) {
  const colors = useColors();
  // The package's class defaults its extra props to `undefined`, which makes every prop `never`: name `object` instead.
  const web = useRef<WebView<object>>(null);
  const url = embedUrl(shortcode);

  useEffect(() => {
    web.current?.injectJavaScript(active ? PLAY : PAUSE);
  }, [active]);

  if (!near) return <View className="flex-1" />;
  return (
    <WebView<object>
      ref={web}
      source={{ uri: url }}
      accessibilityLabel={reels.video}
      style={{ flex: 1, backgroundColor: "transparent" }}
      containerStyle={{ backgroundColor: "transparent" }}
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      allowsFullscreenVideo={false}
      scrollEnabled={false}
      bounces={false}
      setSupportMultipleWindows={false}
      startInLoadingState
      renderLoading={() => (
        <View className="absolute inset-0 items-center justify-center">
          <ActivityIndicator color={colors.onPhoto} />
        </View>
      )}
      onLoadEnd={() => web.current?.injectJavaScript(active ? PLAY : PAUSE)}
      onShouldStartLoadWithRequest={(request) => {
        if (request.url.startsWith(url) || request.url === "about:blank" || !request.isTopFrame) return true;
        const safe = safeWebUrl(request.url);
        if (safe) void Linking.openURL(safe).catch(() => undefined);
        return false;
      }}
      testID="reel-embed"
    />
  );
}

// Board: B1.2 (dev and e2e builds only: component workbench and the visual capture flows open it by deep link)
import { Redirect, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { releaseSplash } from "@/providers/splash";

/**
 * Metro inlines EXPO_PUBLIC_STORYBOOK, so in preview and production (where it is 0) the require below is folded away and Storybook never
 * reaches the bundle. The route stays, and sends anyone who opens it back home.
 */
const workbench: typeof import("../../.rnstorybook") | undefined =
  process.env.EXPO_PUBLIC_STORYBOOK === "1" ? require("../../.rnstorybook") : undefined;

export default function StorybookRoute() {
  // On a fresh install nothing else lifts it: the first screens do, and a story opened by link is not one of them.
  useEffect(releaseSplash, []);
  // device=1 comes from the visual capture: the story follows the device theme and text size, set by the device job.
  const { story, device } = useLocalSearchParams<{ story?: string; device?: string }>();
  return workbench ? workbench.renderStorybook(story, device === "1") : <Redirect href="/" />;
}

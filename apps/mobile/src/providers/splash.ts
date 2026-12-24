import * as SplashScreen from "expo-splash-screen";

/** The splash stays up until the first gate answer, so no screen shows and is then replaced by another. Called once, at module load. */
export function holdSplash(): void {
  SplashScreen.preventAutoHideAsync().catch(() => {});
}

/** Two frames later than asked: the first is still being put on screen, and a splash that leaves before it shows an empty page. */
export function releaseSplash(): void {
  requestAnimationFrame(() => requestAnimationFrame(() => SplashScreen.hide()));
}

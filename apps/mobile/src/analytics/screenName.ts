/**
 * The screen a route is, for `$screen`: its pattern without the groups, so `(app)/event/[id]` is `event/[id]` and no real id is in it.
 * Home is the tabs' own index. Null while the router is still working out where to go.
 */
export function screenName(segments: readonly string[]): string | null {
  const pattern = segments.filter((segment) => !segment.startsWith("(")).join("/");
  return pattern || (segments.includes("(tabs)") ? "home" : null);
}

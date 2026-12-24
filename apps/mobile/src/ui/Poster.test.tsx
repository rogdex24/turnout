import { fireEvent, render, screen } from "@testing-library/react-native";
import { motion } from "@turnout/design-tokens";
import { StyleSheet } from "react-native";
import { HERO_FOOT, Poster, usePhoto } from "./Poster";

/** The props of the images on screen, read from the rendered tree. */
function images(): Record<string, unknown>[] {
  const found: Record<string, unknown>[] = [];
  const walk = (node: unknown) => {
    if (node === null || typeof node !== "object") return;
    if (Array.isArray(node)) return void node.forEach(walk);
    const { props, children } = node as { props?: Record<string, unknown>; children?: unknown };
    if (props && "contentFit" in props) found.push(props);
    walk(children);
  };
  walk(screen.toJSON());
  return found;
}
const recyclingKeys = () => images().map((image) => image.recyclingKey);
const [A, B] = ["https://img.test/a.jpg", "https://img.test/b.jpg"];

test.each(["tile", "featured"] as const)(
  "a %s poster shows the whole photo over a blurred one, with nothing printed on it",
  async (variant) => {
    await render(<Poster variant={variant} title="Open mic" category="comedy" imageUrl={A} />);
    expect(images().map(({ contentFit }) => contentFit)).toEqual(["cover", "contain"]);
    expect(screen.queryByText("Open mic")).toBeNull();
    expect(screen.getByLabelText(/^Open mic, /)).toBeOnTheScreen();
    // By its URL, so a recycled row never shows the last show's.
    expect(recyclingKeys()).toEqual([A, A]);
    await screen.rerender(<Poster variant={variant} title="Jazz night" category="music" imageUrl={B} />);
    expect(recyclingKeys()).toEqual([B, B]);
  },
);

test("the event page's poster keeps its title, below the photo", async () => {
  for (const [title, lines] of [
    ["Open mic", 1],
    ["Sunday board games at the cafe", 2],
  ] as const) {
    await render(<Poster variant="hero" title={title} category="comedy" imageUrl={A} />);
    const { lineHeight } = StyleSheet.flatten(screen.getByText(title).props.style);
    // The title, the 20 dp line under it and the 32 dp around them.
    expect(lines * lineHeight + 52).toBeLessThanOrEqual(HERO_FOOT);
    expect(StyleSheet.flatten(screen.getByTestId("poster-photo").props.style).bottom).toBe(HERO_FOOT);
    await screen.unmount();
  }
});

test("a photo fades in from the network, and one the phone has is drawn at once", async () => {
  await render(<Poster variant="tile" title="Open mic" category="comedy" imageUrl={A} />);
  expect(images()[0]?.transition).toEqual({ duration: motion.swapMs, skipOnCacheHit: "all" });
});

test("a photo that does not load gives way to the drawn poster and its title, and the next event's is tried", async () => {
  function Card({ url }: { url: string }) {
    const { photo, onPhotoError } = usePhoto(url);
    return <Poster variant="tile" title="Open mic" category="comedy" imageUrl={photo} onPhotoError={onPhotoError} />;
  }
  await render(<Card url={A} />);
  await fireEvent(screen.getByTestId("poster-photo"), "error", { nativeEvent: { error: "404" } });
  expect(images()).toEqual([]);
  expect(screen.getByText("Open mic")).toBeOnTheScreen();
  await screen.rerender(<Card url={B} />);
  expect(recyclingKeys()).toEqual([B, B]);
});

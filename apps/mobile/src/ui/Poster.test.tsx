import { render, screen } from "@testing-library/react-native";
import { motion } from "@turnout/design-tokens";
import { Poster } from "./Poster";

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

test.each(["tile", "thumb"] as const)(
  "a %s poster keys its photo by URL, so a recycled row never shows the last show's",
  async (variant) => {
    await render(<Poster variant={variant} title="Open mic" category="comedy" imageUrl="https://img.test/a.jpg" />);
    expect(recyclingKeys()).toEqual(["https://img.test/a.jpg"]);
    await screen.rerender(<Poster variant={variant} title="Jazz night" category="music" imageUrl="https://img.test/b.jpg" />);
    expect(recyclingKeys()).toEqual(["https://img.test/b.jpg"]);
  },
);

test.each(["tile", "thumb"] as const)(
  "a %s poster fades in a photo from the network, and draws one the phone has at once",
  async (variant) => {
    await render(<Poster variant={variant} title="Open mic" category="comedy" imageUrl="https://img.test/a.jpg" />);
    expect(images()[0]?.transition).toEqual({ duration: motion.swapMs, skipOnCacheHit: "all" });
  },
);

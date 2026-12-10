import { render, screen } from "@testing-library/react-native";
import { Poster } from "./Poster";

/** The recycling keys of the images on screen, read from the rendered tree. */
function recyclingKeys(): unknown[] {
  const found: unknown[] = [];
  const walk = (node: unknown) => {
    if (node === null || typeof node !== "object") return;
    if (Array.isArray(node)) return void node.forEach(walk);
    const { props, children } = node as { props?: Record<string, unknown>; children?: unknown };
    if (props && "contentFit" in props) found.push(props.recyclingKey);
    walk(children);
  };
  walk(screen.toJSON());
  return found;
}

test.each(["tile", "thumb"] as const)(
  "a %s poster keys its photo by URL, so a recycled row never shows the last show's",
  async (variant) => {
    await render(<Poster variant={variant} title="Open mic" category="comedy" imageUrl="https://img.test/a.jpg" />);
    expect(recyclingKeys()).toEqual(["https://img.test/a.jpg"]);
    await screen.rerender(<Poster variant={variant} title="Jazz night" category="music" imageUrl="https://img.test/b.jpg" />);
    expect(recyclingKeys()).toEqual(["https://img.test/b.jpg"]);
  },
);

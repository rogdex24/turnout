import { viewSource } from "./viewSource";

it("reads the sources we pass, and anything else as a link", () => {
  expect(viewSource("reel")).toBe("reel");
  // `site` is the server's own.
  for (const from of [undefined, "", "site", "elsewhere", ["home", "reel"]]) expect(viewSource(from)).toBe("link");
});

import fs from "node:fs";
import path from "node:path";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { common } from "@/copy/common";
import { RouteError } from "./RouteError";

const mockReport = jest.fn();
jest.mock("@/analytics", () => ({ reportError: (error: unknown) => mockReport(error) }));

describe("RouteError", () => {
  afterEach(() => jest.restoreAllMocks());

  it("reports the error, retries the screen, and can go Home", async () => {
    const replace = jest.spyOn(router, "replace").mockImplementation(() => undefined);
    const retry = jest.fn(async () => {});
    const error = new Error("render failed");
    await render(<RouteError error={error} retry={retry} />);
    expect(screen.getByText(common.routeError.message)).toBeOnTheScreen();
    expect(mockReport).toHaveBeenCalledWith(error);
    await fireEvent.press(screen.getByText(common.retry));
    expect(retry).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId("route-error-home"));
    expect(replace).toHaveBeenCalledWith("/");
    expect(retry).toHaveBeenCalledTimes(2);
  });

  // Read from source: the dependency rules keep route files from being imported by anything else.
  it.each(["_layout.tsx", path.join("(app)", "_layout.tsx")])("%s exports it as the route ErrorBoundary", (file) => {
    const source = fs.readFileSync(path.join(__dirname, "..", "..", "app", file), "utf8");
    expect(source).toMatch(/^export \{ RouteError as ErrorBoundary \} from "@\/screens\/boot\/RouteError";$/m);
  });
});

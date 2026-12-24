import { render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { LitPage, LitTitle, useLitPage } from "./LitPage";

jest.mock("@/ui/fx/useSettled", () => ({ useSettled: () => false }));

function Page() {
  const page = useLitPage();
  return (
    <LitPage page={page} testID="page">
      <LitTitle page={page} title="Saved" />
      <Text>{page.settled ? "settled" : "waiting"}</Text>
    </LitPage>
  );
}

it("has its title and a still picture of the light while the living one waits to be drawn", async () => {
  await render(<Page />);
  expect(screen.getByText("waiting")).toBeOnTheScreen();
  expect(screen.getByRole("header", { name: "Saved" })).toBeOnTheScreen();
  const still = screen.getByTestId("still-light", { includeHiddenElements: true });
  expect(still).toHaveStyle({ backgroundImage: expect.stringContaining("radial-gradient(ellipse") });
  expect(still.parent).toHaveStyle({ opacity: 1 });
});

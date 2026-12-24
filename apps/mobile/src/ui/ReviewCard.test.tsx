import { fireEvent, render, screen } from "@testing-library/react-native";
import { review as copy } from "@/copy/review";
import { publicReviewFixture } from "@/model/reviewFixtures";
import { ReviewCard } from "./ReviewCard";

test("a card has no Report action unless the screen passes one", async () => {
  await render(<ReviewCard review={publicReviewFixture()} />);
  expect(screen.queryByTestId("review-report")).toBeNull();
});

test("Report names the reviewer for a screen reader and calls the screen's handler", async () => {
  const onReport = jest.fn();
  await render(<ReviewCard review={publicReviewFixture({ firstName: "Meera" })} onReport={onReport} />);
  const button = screen.getByTestId("review-report");
  expect(button).toHaveAccessibleName(copy.card.reportLabel("Meera"));
  expect(screen.getByText(copy.card.report)).toBeOnTheScreen();
  await fireEvent.press(button);
  expect(onReport).toHaveBeenCalledTimes(1);
});

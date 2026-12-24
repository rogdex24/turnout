import type { Meta, StoryObj } from "@storybook/react-native";
import { myReviewFixture } from "@/model/reviewFixtures";
import { initialReviewForm } from "@/model/reviewForm";
import { Matrix } from "@/ui/storybook/Matrix";
import { type ReviewFormState, ReviewFormView } from "./ReviewFormView";

const meta: Meta = { title: "Screens/ReviewForm", component: ReviewFormView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;

const story = (state: ReviewFormState): Story => ({
  render: () => (
    <Matrix framed>
      <ReviewFormView state={state} onChange={noop} onSubmit={noop} onBack={noop} onSeeEvents={noop} />
    </Matrix>
  ),
});

export const Empty = story({ kind: "form", form: initialReviewForm(null), editing: false, saving: false, problem: null });
export const Editing = story({ kind: "form", form: initialReviewForm(myReviewFixture()), editing: true, saving: false, problem: null });
export const Missing = story({ kind: "form", form: initialReviewForm(null), editing: false, saving: false, problem: "missing" });
export const NotAttended = story({ kind: "iWent", saving: false, failed: false, onIWent: noop });
export const Closed = story({ kind: "blocked", reason: "closed" });
export const Gone = story({ kind: "gone" });
export const Loading = story({ kind: "loading" });
export const Posted = story({ kind: "posted" });

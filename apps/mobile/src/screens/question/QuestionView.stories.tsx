import type { Meta, StoryObj } from "@storybook/react-native";
import { ChartBar, MapPin } from "phosphor-react-native";
import { question } from "@/copy/question";
import { Stage } from "@/ui/fx/Stage";
import { Matrix } from "@/ui/storybook/Matrix";
import { QuestionView } from "./QuestionView";

const meta: Meta = { title: "Screens/Question", component: QuestionView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;

export const Usage: Story = {
  render: () => (
    <Matrix framed>
      <Stage>
        <QuestionView icon={ChartBar} copy={question.usage} onYes={noop} onNo={noop} testID="usage" />
      </Stage>
    </Matrix>
  ),
};
export const Location: Story = {
  render: () => (
    <Matrix framed>
      <Stage>
        <QuestionView icon={MapPin} copy={question.location} onYes={noop} primary testID="location" />
      </Stage>
    </Matrix>
  ),
};
export const LocationAnsweredOnPhone: Story = {
  render: () => (
    <Matrix framed>
      <Stage>
        <QuestionView
          icon={MapPin}
          copy={{ ...question.location, note: question.location.noteNotAsked }}
          onYes={noop}
          onNo={noop}
          testID="location"
        />
      </Stage>
    </Matrix>
  ),
};
export const LocationAsking: Story = {
  render: () => (
    <Matrix framed>
      <Stage>
        <QuestionView icon={MapPin} copy={question.location} onYes={noop} primary busy testID="location" />
      </Stage>
    </Matrix>
  ),
};

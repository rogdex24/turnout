import type { Meta, StoryObj } from "@storybook/react-native";
import { View } from "react-native";
import { Matrix } from "@/ui/storybook/Matrix";
import { BookingAnswerView } from "./BookingAnswer";

const meta: Meta = { title: "Screens/BookingAnswer", component: BookingAnswerView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;

export const States: Story = {
  render: () => (
    <Matrix padded>
      <View className="gap-6 py-2">
        <BookingAnswerView state="ask" onAnswer={noop} />
        <BookingAnswerView state="ask" failed onAnswer={noop} />
        <BookingAnswerView state="booked" onAnswer={noop} />
      </View>
    </Matrix>
  ),
};

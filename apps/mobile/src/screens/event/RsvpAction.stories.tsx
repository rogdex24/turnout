import type { Meta, StoryObj } from "@storybook/react-native";
import { View } from "react-native";
import { Matrix } from "@/ui/storybook/Matrix";
import { RsvpActionView } from "./RsvpAction";

const meta: Meta = { title: "Screens/RsvpAction", component: RsvpActionView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;
const props = { host: "Terrace Sessions", onForm: noop, onMessage: noop, onCantCome: noop };

export const States: Story = {
  render: () => (
    <Matrix padded>
      <View className="gap-6 py-2">
        <RsvpActionView {...props} app="instagram" mine={null} />
        <RsvpActionView {...props} app="instagram" mine={{ shared: false, instagram: null, passed: false }} />
        <RsvpActionView {...props} app="whatsapp" mine={{ shared: true, instagram: null, passed: false }} failed />
        <RsvpActionView {...props} app="whatsapp" host={null} mine={{ shared: true, instagram: null, passed: true }} />
        <RsvpActionView {...props} app="whatsapp" mine={undefined} />
      </View>
    </Matrix>
  ),
};

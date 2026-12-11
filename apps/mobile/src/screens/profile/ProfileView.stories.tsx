import type { Meta, StoryObj } from "@storybook/react-native";
import { profile } from "@/copy/profile";
import { EMPTY_DRAFT } from "@/model/profileForm";
import { Matrix } from "@/ui/storybook/Matrix";
import { ProfileView, type ProfileViewProps } from "./ProfileView";

const meta: Meta = { title: "Screens/Profile", component: ProfileView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;

function frame(props: Partial<ProfileViewProps>) {
  return (
    <Matrix framed>
      <ProfileView draft={{ firstName: "Ananya" }} onFirstName={noop} onSave={noop} {...props} />
    </Matrix>
  );
}

export const Empty: Story = { render: () => frame({ draft: EMPTY_DRAFT }) };
export const Filled: Story = { render: () => frame({}) };
export const Saving: Story = { render: () => frame({ saving: true }) };
export const Saved: Story = { render: () => frame({ saved: true, onBack: noop }) };
export const SettingsWithBack: Story = { render: () => frame({ onBack: noop }) };
export const MissingName: Story = { render: () => frame({ draft: EMPTY_DRAFT, errors: { firstName: profile.firstName.errors.required } }) };
export const Offline: Story = { render: () => frame({ errors: { form: profile.errors.offline } }) };

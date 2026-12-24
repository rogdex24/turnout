import type { Meta, StoryObj } from "@storybook/react-native";
import { Matrix } from "@/ui/storybook/Matrix";
import { type RsvpFormFields, type RsvpFormState, RsvpFormView } from "./RsvpFormView";

const meta: Meta = { title: "Screens/RsvpForm", component: RsvpFormView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;

const story = (state: RsvpFormState): Story => ({
  render: () => (
    <Matrix framed>
      <RsvpFormView state={state} onInstagram={noop} onAnswer={noop} onBack={noop} onSeeEvents={noop} />
    </Matrix>
  ),
});

const fields: RsvpFormFields = {
  title: "Terrace open mic",
  when: "Sat 31 Oct, 7:00 PM",
  host: "Terrace Sessions",
  firstName: "Ananya",
  phoneLast4: "0123",
  instagram: "",
  saving: null,
  problem: null,
};

export const Empty = story({ kind: "form", ...fields });
export const BadHandle = story({ kind: "form", ...fields, instagram: "not a name", problem: "badHandle" });
export const Failed = story({ kind: "form", ...fields, problem: "failed" });
export const Saving = story({ kind: "form", ...fields, saving: "share" });
export const NoHostName = story({ kind: "form", ...fields, host: null, firstName: null });
export const Closed = story({ kind: "closed" });
export const Gone = story({ kind: "gone" });
export const Loading = story({ kind: "loading" });

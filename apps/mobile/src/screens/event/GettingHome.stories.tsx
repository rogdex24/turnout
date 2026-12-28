import type { Meta, StoryObj } from "@storybook/react-native";
import { eventDetailFixture } from "@/api/eventFixtures";
import { Matrix } from "@/ui/storybook/Matrix";
import { GettingHome } from "./GettingHome";

const meta: Meta = { title: "Screens/GettingHome", component: GettingHome };

export default meta;
type Story = StoryObj;

const noop = () => undefined;
const NOW = Date.parse("2026-12-28T12:00:00+05:30");
const MADHAPUR = { lat: 17.4472, lng: 78.4005 };
const RAIDURG = { lat: 17.434, lng: 78.3772 };

const at =
  (over: { lat: number | null; lng: number | null; starts?: string; ends?: string | null }, now = NOW) =>
  () => (
    <Matrix padded>
      <GettingHome
        event={eventDetailFixture({
          venue: { name: "Phoenix Arena", area: "hitec-city", lat: over.lat, lng: over.lng },
          starts_at: over.starts ?? "2027-01-02T19:00:00+05:30",
          ends_at: over.ends ?? null,
        })}
        now={now}
        onDirections={noop}
        onOpenLink={noop}
      />
    </Matrix>
  );

/** A station in the middle of a line: the rail runs on past it. */
export const OnTheLine: Story = { render: at({ ...MADHAPUR, ends: "2027-01-02T22:00:00+05:30" }) };
/** A station where the line ends, and no end time. */
export const EndOfTheLine: Story = { render: at(RAIDURG) };
export const AfterTheLastTrain: Story = { render: at({ ...MADHAPUR, ends: "2027-01-03T00:30:00+05:30" }) };
export const NoMetroNear: Story = { render: at({ lat: 17.25, lng: 78.3 }) };
export const NoExactPoint: Story = { render: at({ lat: null, lng: null }) };
/** 90 days after the timings were checked. */
export const TimingsTooOld: Story = {
  render: at({ ...MADHAPUR, starts: "2027-05-01T19:00:00+05:30" }, Date.parse("2027-04-10T12:00:00+05:30")),
};
/** By day only the way there is left. */
export const Daytime: Story = { render: at({ ...MADHAPUR, starts: "2027-01-02T10:00:00+05:30" }) };

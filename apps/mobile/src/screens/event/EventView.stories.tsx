import type { Meta, StoryObj } from "@storybook/react-native";
import { eventDetailFixture, TICKETS_BY_WHO, TICKETS_IN_A_RANGE } from "@/api/eventFixtures";
import { event as copy } from "@/copy/event";
import { holiday } from "@/copy/holiday";
import { eventReviewsFixture } from "@/model/reviewFixtures";
import { ReviewActionView } from "@/screens/review/ReviewAction";
import { Matrix } from "@/ui/storybook/Matrix";
import { BookingAnswerView } from "./BookingAnswer";
import { EventReviewsView } from "./EventReviews";
import { EventView, type EventViewProps } from "./EventView";

const meta: Meta = { title: "Screens/Event", component: EventView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;

const base: EventViewProps = {
  detail: { status: "ready", event: eventDetailFixture() },
  onBack: noop,
  onRetry: noop,
  onSeeEvents: noop,
  onOpenLink: noop,
  onBook: noop,
  onOpenHost: noop,
  saved: false,
  onToggleSave: noop,
  started: false,
  reviewAction: <ReviewActionView action="write" onIWent={noop} onWrite={noop} />,
  reviews: <EventReviewsView reviews={eventReviewsFixture()} />,
};

const ready = (event = eventDetailFixture(), over: Partial<EventViewProps> = {}) => framed({ detail: { status: "ready", event }, ...over });

const framed = (props: Partial<EventViewProps>) => () => (
  <Matrix framed>
    <EventView {...base} {...props} />
  </Matrix>
);

const NO_REVIEWS = eventReviewsFixture({
  rollup: { count: 0, averageRating: null, newcomerFriendly: { yes: 0, somewhat: 0, no: 0 } },
  reviews: [],
});

export const Loading: Story = { render: framed({ detail: { status: "loading" } }) };
export const Ready: Story = { render: ready() };
export const Saved: Story = { render: ready(eventDetailFixture(), { saved: true }) };
/** On one of the days of a holiday break. */
export const HolidayBreak: Story = {
  render: ready(eventDetailFixture({ starts_at_local: "2027-01-15T20:00:00+05:30" }), { holiday: holiday.during("Sankranti", false) }),
};
/** Back from the booking page. */
export const AskBooked: Story = {
  render: ready(eventDetailFixture(), { bookingAnswer: <BookingAnswerView state="ask" onAnswer={noop} /> }),
};
/** A listing with no host, no series, no tags, no newcomer notes and no reviews yet. */
export const Bare: Story = {
  render: ready(
    eventDetailFixture({
      organiser: null,
      series: null,
      tags: [],
      newcomer: { note: null, skill_level: null, what_to_bring: null, typical_size: null, languages: [] },
    }),
    { reviewAction: null, reviews: <EventReviewsView reviews={NO_REVIEWS} /> },
  ),
};
const EVENING = {
  ...eventDetailFixture().newcomer,
  food: "veg_only",
  alcohol: "none",
  taking_part: "watch_ok",
  find_us: "The long table by the yellow lamp. Ask for board games.",
} as const;
/** The host has answered everything. */
export const WhatItsLike: Story = { render: ready(eventDetailFixture({ newcomer: EVENING })) };
/** The day of the event: how to find the host is the one thing to read at the door. */
export const DayOf: Story = { render: ready(eventDetailFixture({ newcomer: EVENING }), { today: true, saved: true }) };
/** The day of the event, and the host has said nothing else. */
export const DayOfLineOnly: Story = {
  render: ready(
    eventDetailFixture({
      newcomer: {
        note: null,
        skill_level: null,
        what_to_bring: null,
        typical_size: null,
        languages: [],
        find_us: "Upstairs, past the bookshop. Look for the host with the blue notebook and the big board by the second window.",
      },
    }),
    { today: true },
  ),
};
/** Everything that can stand above the ticket does, so Book starts under the first screen and its copy is docked from the start. */
export const BookFurtherDown: Story = {
  render: ready(eventDetailFixture({ newcomer: EVENING, tickets: TICKETS_BY_WHO, price_min: 3499, price_max: null }), {
    today: true,
    holiday: holiday.during("Sankranti", false),
    bookingAnswer: <BookingAnswerView state="ask" onAnswer={noop} />,
  }),
};
export const LongTitle: Story = {
  render: ready(eventDetailFixture({ title: "An Evening of Ghazals and Stories from the Old City of Hyderabad", category: "theatre" })),
};
export const FreeNoVenue: Story = {
  render: ready(
    eventDetailFixture({
      is_free: true,
      price_min: null,
      price_max: null,
      category: "comedy",
      venue: { name: null, area: "jubilee-hills", lat: null, lng: null },
    }),
  ),
};
export const DateOnlyNoTicket: Story = {
  render: ready(eventDetailFixture({ starts_at_local: "2026-11-07", ticket_url: "", price_max: null })),
};
/** Women, men and couples pay different amounts, so no price stands for everybody. */
export const PricesDiffer: Story = {
  render: ready(eventDetailFixture({ price_min: 3499, price_max: null, tickets: TICKETS_BY_WHO })),
};
export const TicketRange: Story = {
  render: ready(eventDetailFixture({ price_min: 799, price_max: null, tickets: TICKETS_IN_A_RANGE })),
};
const STARTS = "2026-10-30T14:30:00.000Z";
/** It moved to another day and place after the person saved it. */
export const Changed: Story = {
  render: ready(eventDetailFixture(), {
    saved: true,
    checked: copy.checked(0),
    change: {
      eventId: "monsoon-theory",
      time: { was: { startsAt: "2026-10-29T13:30:00.000Z", isAllDay: false }, now: { startsAt: STARTS, isAllDay: false } },
      place: { was: "Lamakaan", now: "Phoenix Arena" },
      backOn: false,
    },
  }),
};
export const CalledOff: Story = { render: ready(eventDetailFixture({ status: "called_off" }), { reviewAction: null, reviews: null }) };
/** Not seen on its site for days. */
export const CheckedLongAgo: Story = { render: ready(eventDetailFixture(), { checked: copy.checked(5) }) };
export const NotFound: Story = { render: framed({ detail: { status: "not_found" } }) };
export const ErrorServer: Story = { render: framed({ detail: { status: "error", kind: "server" } }) };
export const ErrorOffline: Story = { render: framed({ detail: { status: "error", kind: "offline" } }) };

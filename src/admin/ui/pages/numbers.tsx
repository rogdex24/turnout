import { useState } from "react";
import { type Column, DataTable } from "@/components/data-table";
import { Bar, DayChart, number, PEOPLE_RULE, RangePicker, Section, Tiles, useRangeQuery } from "@/components/numbers";
import { ErrorAlert, PageHeader } from "@/components/page";
import { Button } from "@/components/ui/button";
import { useApi } from "../api";
import { areaName, dayName, istTime } from "../lib/format";
import { Link } from "../router";
import type { HostNumbersResponse, NumbersResponse } from "../types";

const RIGHT = "text-right tabular-nums";
const LINK = "font-medium underline-offset-4 hover:underline";

const countOf = (n: number, one: string): string => `${number(n)} ${n === 1 ? one : `${one}s`}`;

type Day = NumbersResponse["days"][number];
type Host = NumbersResponse["hosts"][number];
type Event = NumbersResponse["events"][number];

const VIEW_COLUMNS: Column<Host | Event>[] = [
  { header: "People", cell: (row) => number(row.people), className: RIGHT },
  { header: "Opens", cell: (row) => number(row.opens), className: RIGHT },
  { header: "Saves", cell: (row) => number(row.saves), className: RIGHT },
  { header: "Booking taps", cell: (row) => number(row.taps), className: RIGHT },
];

const DAY_COLUMNS: Column<Day>[] = [
  { header: "Day", cell: (day) => dayName(day.day) },
  { header: "People", cell: (day) => number(day.people), className: RIGHT },
  { header: "Opens", cell: (day) => number(day.opens), className: RIGHT },
  { header: "Booking taps", cell: (day) => number(day.taps), className: RIGHT },
];

function AreaTable({ areas }: { areas: { area: string; people: number | null }[] | undefined }) {
  const max = Math.max(0, ...(areas ?? []).map((row) => row.people ?? 0));
  return (
    <DataTable
      columns={[
        { header: "Area", cell: (row) => areaName(row.area) },
        { header: "People", cell: (row) => (row.people === null ? "under 10" : number(row.people)), className: RIGHT },
        { header: "", cell: (row) => row.people !== null && <Bar value={row.people} max={max} />, className: "w-1/2" },
      ]}
      rows={areas}
      rowKey={(row) => row.area}
      empty="Nobody looked at an event in these days."
    />
  );
}

/** What everyone looked at: totals, the trend, the hosts and events on top, and where the viewers are. */
export function NumbersPage() {
  const range = useRangeQuery();
  const { data, error, loading } = useApi<NumbersResponse>(`/api/numbers?${range}`);
  const hostColumns: Column<Host>[] = [
    {
      header: "Host",
      cell: (host) => (
        <Link to={`/numbers/${host.id}?${range}`} className={LINK}>
          {host.name}
        </Link>
      ),
      className: "max-w-80 truncate",
    },
    ...VIEW_COLUMNS,
  ];
  const eventColumns: Column<Event>[] = [
    { header: "Event", cell: (event) => <span className="font-medium">{event.title}</span>, className: "max-w-80 truncate" },
    { header: "Host", cell: (event) => event.hostName ?? "-", className: "max-w-56 truncate" },
    { header: "Starts (IST)", cell: (event) => istTime(event.startsAt) },
    ...VIEW_COLUMNS,
  ];
  return (
    <>
      <PageHeader title="Numbers" description={`Who looked at events, in the app and on the website. ${PEOPLE_RULE}`} />
      <RangePicker range={data?.range} />
      {error && <ErrorAlert error={error} />}
      {data && (
        <>
          <Tiles
            tiles={[
              { label: "People who looked at an event", value: data.views.people, note: countOf(data.views.times, "open") },
              { label: "Event saves", value: data.saves, note: "still saved today" },
              { label: "People who tapped to book", value: data.booking.people, note: countOf(data.booking.times, "tap") },
            ]}
          />
          <Section title="People a day">
            <DayChart days={data.days} />
            <details className="mt-3 text-sm">
              <summary className="text-muted-foreground cursor-pointer">Show the days as a table</summary>
              <div className="mt-2 max-w-2xl">
                <DataTable columns={DAY_COLUMNS} rows={[...data.days].reverse()} rowKey={(day) => day.day} empty="No days." />
              </div>
            </details>
          </Section>
        </>
      )}
      <Section title="Top hosts" note="By people who looked at the host's events. Someone who opened two of them on a day is one person.">
        <DataTable
          columns={hostColumns}
          rows={data?.hosts}
          loading={loading}
          rowKey={(host) => host.id}
          empty="Nobody looked at an event with a host in these days."
        />
      </Section>
      <Section title="Top events">
        <DataTable
          columns={eventColumns}
          rows={data?.events}
          loading={loading}
          rowKey={(event) => event.id}
          empty="Nobody looked at an event in these days."
        />
      </Section>
      <Section
        title="Where viewers are"
        note="The area of a member's last location, if they share it. Everyone on the website is under Not known."
      >
        <div className="max-w-2xl">
          <AreaTable areas={data?.areas} />
        </div>
      </Section>
    </>
  );
}

const SOURCE_NAMES: Record<string, string> = {
  home: "Home",
  search: "Search",
  reel: "A reel",
  event: "Another event",
  host: "The host's page",
  saved: "Saved events",
  picks: "The picks",
  link: "A shared link",
  notice: "A notification",
  site: "The website",
};
const CHANNEL_NAMES: Record<string, string> = { app: "App", web: "Website" };

type HostEvent = HostNumbersResponse["events"][number];
type Counted = HostNumbersResponse["sources"][number];

const HOST_EVENT_COLUMNS: Column<HostEvent>[] = [
  { header: "Event", cell: (event) => <span className="font-medium">{event.title}</span>, className: "max-w-80 truncate" },
  { header: "Starts (IST)", cell: (event) => istTime(event.startsAt) },
  { header: "People", cell: (event) => number(event.people), className: RIGHT },
  { header: "Opens", cell: (event) => number(event.opens), className: RIGHT },
  { header: "From a reel", cell: (event) => number(event.fromReel), className: RIGHT },
  { header: "Saves", cell: (event) => number(event.saves), className: RIGHT },
  { header: "Tapped to book", cell: (event) => number(event.tapPeople), className: RIGHT },
  { header: "Taps", cell: (event) => number(event.taps), className: RIGHT },
  { header: "Said they went", cell: (event) => number(event.went), className: RIGHT },
];

const countedColumns = (first: string, names: Record<string, string>, times: string): Column<Counted>[] => [
  { header: first, cell: (row) => names[row.key] ?? row.key },
  { header: "People", cell: (row) => number(row.people), className: RIGHT },
  { header: times, cell: (row) => number(row.times), className: RIGHT },
];

/** The message to the host, as it will be pasted. The text stays on the page, so it can be read first and copied by hand. */
function WhatsAppMessage({ text }: { text: string }) {
  const [state, setState] = useState<"ready" | "copied" | "failed">("ready");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      // No clipboard outside https and localhost.
      setState("failed");
    }
  };
  return (
    <div className="max-w-md">
      <pre className="bg-muted mb-2 rounded-lg p-3 font-sans text-sm whitespace-pre-wrap">{text}</pre>
      <Button onClick={() => void copy()}>{state === "copied" ? "Copied" : "Copy for WhatsApp"}</Button>
      <p role="status" className="text-muted-foreground mt-1 text-xs">
        {state === "copied" && "The message is on your clipboard."}
        {state === "failed" && "The browser refused. Select the text above and copy it."}
      </p>
    </div>
  );
}

/** What Turnout did for one host, and the message to send them. */
export function HostNumbersPage({ id }: { id: string }) {
  const range = useRangeQuery();
  const { data, error } = useApi<HostNumbersResponse>(`/api/numbers/${encodeURIComponent(id)}?${range}`);
  return (
    <>
      <Link to={`/numbers?${range}`} className="text-muted-foreground text-sm underline-offset-4 hover:underline">
        All numbers
      </Link>
      <PageHeader title={data?.host.name ?? "Host"} description={PEOPLE_RULE} />
      <RangePicker range={data?.range} />
      {error && <ErrorAlert error={error} />}
      {data && (
        <>
          <Tiles
            tiles={[
              { label: "Saw a reel", value: data.reelSeen.people, note: `${countOf(data.reelSeen.times, "time")}, on screen` },
              {
                label: "Watched a reel",
                value: data.reelWatched.people,
                note: `${countOf(data.reelWatched.times, "time")}, 3 seconds or more`,
              },
              {
                label: "Opened the event from a reel",
                value: data.openedFromReel.people,
                note: countOf(data.openedFromReel.times, "open"),
              },
              { label: "Looked at an event", value: data.eventViews.people, note: countOf(data.eventViews.times, "open") },
              { label: "Looked at the host page", value: data.pageViews.people, note: countOf(data.pageViews.times, "open") },
              { label: "Event saves", value: data.saves, note: "still saved today" },
              { label: "New followers", value: data.followers, note: "of the host or a series, still following" },
              { label: "Tapped to book", value: data.booking.people, note: countOf(data.booking.times, "tap") },
              { label: "Went to the website", value: data.website.people, note: `${countOf(data.website.times, "tap")}, in the app` },
              { label: "Went to Instagram", value: data.instagram.people, note: `${countOf(data.instagram.times, "tap")}, in the app` },
              { label: "Said they went", value: data.went, note: "answered in these days" },
              {
                label: "Reviews",
                value: data.reviews.count,
                note: data.reviews.average === null ? "none in these days" : `average ${data.reviews.average} out of 5`,
              },
            ]}
          />
          <div className="grid gap-x-6 lg:grid-cols-2">
            <div className="min-w-0">
              <Section title="Message for the host" note="Totals only. Lines with nothing to count are left out, except booking taps.">
                <WhatsAppMessage key={data.summary} text={data.summary} />
              </Section>
              <Section title="Booking taps">
                <DataTable
                  columns={countedColumns("Where", CHANNEL_NAMES, "Taps")}
                  rows={data.bookingByChannel}
                  rowKey={(row) => row.key}
                  empty="Nobody tapped to book in these days."
                />
              </Section>
            </div>
            <div className="min-w-0">
              <Section title="How people reached the events" note="Someone who came two ways on one day counts in both.">
                <DataTable
                  columns={countedColumns("From", SOURCE_NAMES, "Opens")}
                  rows={data.sources}
                  rowKey={(row) => row.key}
                  empty="Nobody looked at an event in these days."
                />
              </Section>
              <Section
                title="Where viewers are"
                note="The area of a member's last location, if they share it. For you, not for the host. An area with fewer than 10 visits shows no number, and one person on ten days is ten visits."
              >
                <AreaTable areas={data.areas} />
              </Section>
            </div>
          </div>
          <Section title="Event by event" note="Events with nothing to count in these days are left out.">
            <DataTable
              columns={HOST_EVENT_COLUMNS}
              rows={data.events}
              rowKey={(event) => event.id}
              empty="Nothing to count in these days."
            />
          </Section>
        </>
      )}
    </>
  );
}

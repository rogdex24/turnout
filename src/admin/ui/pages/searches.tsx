import { type Column, DataTable } from "@/components/data-table";
import { number, RangePicker, Section, useRangeQuery } from "@/components/numbers";
import { ErrorAlert, PageHeader } from "@/components/page";
import { Button } from "@/components/ui/button";
import { useApi } from "../api";
import { areaName, istTime, percent } from "../lib/format";
import { Link, useLocation } from "../router";
import type { SearchesResponse } from "../types";

const RIGHT = "text-right tabular-nums";

type Group = SearchesResponse["top"][number];
type AreaRow = SearchesResponse["areas"][number];
type Row = SearchesResponse["latest"][number];

const text = (row: { text: string }) => <span className="font-medium">{row.text}</span>;
const TEXT = "max-w-72 truncate";

const MISSING_COLUMNS: Column<Group>[] = [
  { header: "Search", cell: text, className: TEXT },
  { header: "Times not found", cell: (group) => number(group.notFound), className: RIGHT },
  { header: "Latest search found", cell: (group) => number(group.lastResults), className: RIGHT },
  { header: "Last searched (IST)", cell: (group) => istTime(group.lastAt) },
];

const TOP_COLUMNS: Column<Group>[] = [
  { header: "Search", cell: text, className: TEXT },
  { header: "Searches", cell: (group) => number(group.searches), className: RIGHT },
  { header: "Average results", cell: (group) => number(group.averageResults), className: RIGHT },
  {
    header: "Opened an event",
    cell: (group) => `${number(group.opened)} (${percent(group.opened, group.searches)})`,
    className: RIGHT,
  },
];

const LATEST_COLUMNS: Column<Row>[] = [
  { header: "When (IST)", cell: (row) => istTime(row.at) },
  { header: "Search", cell: text, className: "max-w-52 truncate" },
  { header: "Results", cell: (row) => number(row.results), className: RIGHT },
  { header: "Where", cell: (row) => (row.place === "map" ? "Website map" : "App") },
  { header: "Area", cell: (row) => areaName(row.area) },
  { header: "Opened", cell: (row) => row.openedTitle ?? "-", className: "max-w-52 truncate" },
];

/** What people type in search. What they did not find comes first: it says what to add. */
export function SearchesPage() {
  const range = useRangeQuery();
  const { search } = useLocation();
  const area = search.get("area");
  const { data, error, loading } = useApi<SearchesResponse>(`/api/searches?${range}${area ? `&area=${encodeURIComponent(area)}` : ""}`);
  const areaColumns: Column<AreaRow>[] = [
    {
      header: "Area",
      cell: (row) => (
        <Link
          to={`/searches?${range}&area=${encodeURIComponent(row.area)}`}
          className="font-medium underline-offset-4 hover:underline"
          aria-current={row.area === area}
        >
          {areaName(row.area)}
        </Link>
      ),
    },
    { header: "Searches", cell: (row) => number(row.searches), className: RIGHT },
    { header: "Not found", cell: (row) => number(row.notFound), className: RIGHT },
  ];
  return (
    <>
      <PageHeader
        title="Searches"
        description="What people type in the app and on the website map. Counts are searches, not people: no name is kept with a search. Case and spaces are ignored, and times are cut to the hour. Not found means no exact match; on the map, only the dates it was showing are searched."
      />
      <RangePicker range={data?.range}>
        {area && (
          <Button asChild size="sm" variant="secondary">
            <Link to={`/searches?${range}`}>{areaName(area)} only. Show all areas</Link>
          </Button>
        )}
      </RangePicker>
      {error && <ErrorAlert error={error} />}
      <Section
        title="Searched and not found"
        note="Look for hosts who run these. When the latest search found something, it may be listed by now."
      >
        <DataTable
          columns={MISSING_COLUMNS}
          rows={data?.missing}
          loading={loading}
          rowKey={(group) => group.text}
          empty="Every search in these days found something."
        />
      </Section>
      <Section title="Most searched">
        <DataTable
          columns={TOP_COLUMNS}
          rows={data?.top}
          loading={loading}
          rowKey={(group) => group.text}
          empty="Nobody searched in these days."
        />
      </Section>
      <Section title="By area" note="Pick one to see its searches.">
        <div className="max-w-2xl">
          <DataTable
            columns={areaColumns}
            rows={data?.areas}
            loading={loading}
            rowKey={(row) => row.area}
            empty="Nobody searched in these days."
          />
        </div>
      </Section>
      <Section title="Latest searches">
        <DataTable
          columns={LATEST_COLUMNS}
          rows={data?.latest}
          loading={loading}
          rowKey={(row) => row.id}
          empty="Nobody searched in these days."
        />
      </Section>
    </>
  );
}

import { type Column, DataTable } from "@/components/data-table";
import { ErrorAlert, PageHeader } from "@/components/page";
import { Input } from "@/components/ui/input";
import { useApi } from "../api";
import { istTime, percent } from "../lib/format";
import { navigate, useLocation } from "../router";
import type { FunnelResponse } from "../types";

type Row = FunnelResponse["shows"][number];
type Count = { key: string; n: number };

/** Each step with the share of the step before it, so the leak is where the share drops. */
const step = (key: keyof FunnelResponse["total"], before?: keyof FunnelResponse["total"]): Column<Row> => ({
  header:
    key === "ticketApproved"
      ? "Ticket approved"
      : key === "checkedIn"
        ? "Checked in"
        : key === "wentAgain"
          ? "Went again"
          : key[0]?.toUpperCase() + key.slice(1),
  cell: (r) => (before ? `${r[key]} (${percent(r[key], r[before])})` : r[key]),
  className: "whitespace-nowrap tabular-nums",
});

const countColumns = (label: string): Column<Count>[] => [
  { header: label, cell: (c) => c.key },
  { header: "Count", cell: (c) => c.n, className: "tabular-nums" },
];

export function FunnelPage() {
  const { search } = useLocation();
  const { data, error, loading } = useApi<FunnelResponse>(`/api/funnel?${search}`);
  const set = (name: string, value: string) => {
    const next = new URLSearchParams(search);
    if (value) next.set(name, value);
    else next.delete(name);
    navigate(`/funnel?${next}`, { replace: true });
  };
  const columns: Column<Row>[] = [
    { header: "Show", cell: (r) => <span className="font-medium">{r.title}</span>, className: "max-w-72 truncate" },
    { header: "Start (IST)", cell: (r) => (r.eventId === "" ? "-" : istTime(r.startsAt)), className: "whitespace-nowrap" },
    step("plans"),
    step("ticketApproved", "plans"),
    step("grouped", "ticketApproved"),
    step("live", "grouped"),
    step("checkedIn", "live"),
    { header: "Met (pairs / groups)", cell: (r) => `${r.metPairs} / ${r.groupsMet}`, className: "whitespace-nowrap tabular-nums" },
    step("wentAgain", "checkedIn"),
  ];
  const rows = data ? [{ eventId: "", title: "All shows", startsAt: "", ...data.total }, ...data.shows] : undefined;
  const entries = (record: Record<string, number> | undefined) =>
    record ? Object.entries(record).map(([key, n]) => ({ key, n })) : undefined;
  return (
    <>
      <PageHeader
        title="Funnel"
        description="The v1 loop for shows that start in the range: counts of plans at each step, never a person. Went again counts a later group within 60 days, so recent shows can still grow."
        actions={
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-xs">
              From
              <Input
                type="date"
                className="w-36"
                value={data?.from ?? search.get("from") ?? ""}
                onChange={(e) => set("from", e.target.value)}
              />
            </label>
            <label className="grid gap-1 text-xs">
              To
              <Input type="date" className="w-36" value={data?.to ?? search.get("to") ?? ""} onChange={(e) => set("to", e.target.value)} />
            </label>
          </div>
        }
      />
      {error && <ErrorAlert error={error} />}
      <DataTable columns={columns} rows={rows} loading={loading} rowKey={(r) => r.eventId || "total"} empty="No plans in this range." />
      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <div>
          <h2 className="mb-2 font-medium">Gender split across groups</h2>
          <DataTable
            columns={countColumns("Gender")}
            rows={entries(data?.genders)}
            loading={loading}
            rowKey={(c) => c.key}
            empty="No groups."
          />
        </div>
        <div>
          <h2 className="mb-2 font-medium">Why plans ended without a show</h2>
          <DataTable
            columns={countColumns("Reason")}
            rows={entries(data?.reasons)}
            loading={loading}
            rowKey={(c) => c.key}
            empty="No plan ended early."
          />
        </div>
      </div>
    </>
  );
}

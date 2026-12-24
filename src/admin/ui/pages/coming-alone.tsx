import { type Column, DataTable } from "@/components/data-table";
import { ErrorAlert, PageHeader } from "@/components/page";
import { useApi } from "../api";
import { istTime } from "../lib/format";
import type { ComingAloneResponse } from "../types";

const POLL_MS = 5 * 60_000;

type Row = ComingAloneResponse["events"][number];

/** Read only. The operator passes these first names to each host so someone can greet the member at the door. */
export function ComingAlonePage() {
  const { data, error, loading } = useApi<ComingAloneResponse>("/api/coming-alone", () => POLL_MS);
  const columns: Column<Row>[] = [
    { header: "Starts (IST)", cell: (e) => istTime(e.startsAt), className: "whitespace-nowrap" },
    { header: "Event", cell: (e) => e.title },
    { header: "First names", cell: (e) => e.firstNames.join(", ") },
  ];
  return (
    <>
      <PageHeader
        title="Coming alone"
        description="Members going alone who asked us to tell the host their first name. Names show from 24 hours before an event until it ends, then they are deleted. Send them to the host for that event only."
      />
      {error && <ErrorAlert error={error} />}
      <DataTable
        columns={columns}
        rows={data?.events}
        loading={loading}
        rowKey={(e) => e.eventId}
        empty="Nobody coming alone has asked us to tell a host in the next 24 hours."
      />
    </>
  );
}

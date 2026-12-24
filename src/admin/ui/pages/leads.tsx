import { useState } from "react";
import { type Column, DataTable } from "@/components/data-table";
import { ErrorAlert, PageHeader } from "@/components/page";
import { Button } from "@/components/ui/button";
import { request, useApi } from "../api";
import { istTime } from "../lib/format";
import type { LeadsResponse } from "../types";

type Row = LeadsResponse["events"][number];

/** Who said "I'm coming", per event, and the message that hands the willing ones to the host. */
export function LeadsPage() {
  const { data, error, loading, reload } = useApi<LeadsResponse>("/api/rsvps");
  const [message, setMessage] = useState<{ title: string; text: string }>();
  const [failure, setFailure] = useState<string>();

  const pass = async (row: Row) => {
    setFailure(undefined);
    setMessage(undefined);
    try {
      const { text } = await request<{ text: string }>(`/api/rsvps/${row.eventId}/pass`, { method: "POST" });
      setMessage({ title: row.title, text });
      reload();
    } catch (caught) {
      setFailure(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const columns: Column<Row>[] = [
    { header: "Starts (IST)", cell: (e) => istTime(e.startsAt), className: "whitespace-nowrap" },
    { header: "Event", cell: (e) => <span className="font-medium">{e.title}</span>, className: "max-w-64 truncate" },
    {
      header: "Host",
      cell: (e) =>
        e.link ? (
          <a className="underline underline-offset-4" href={e.link} target="_blank" rel="noreferrer">
            {e.host ?? "Open"}
          </a>
        ) : (
          (e.host ?? "-")
        ),
    },
    { header: "Said coming", cell: (e) => e.coming, className: "text-right" },
    { header: "Will share", cell: (e) => e.shared, className: "text-right" },
    { header: "Not passed on yet", cell: (e) => e.unpassed, className: "text-right" },
    {
      header: "",
      className: "text-right",
      cell: (e) =>
        e.open && e.shared > 0 ? (
          <Button size="sm" variant="outline" onClick={() => void pass(e)}>
            Write the message
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader
        title="Leads"
        description="People who said they are coming to an event with no booking page. Tell a host the count freely. Write the message only once the host has said yes to getting names: it marks those people as passed on and their app says the host has their number. It stops working when the event starts, is taken down, or gets a booking page. Never charge per name."
      />
      {error && <ErrorAlert error={error} />}
      {failure && <ErrorAlert error={failure} title="No message written" />}
      {message && (
        <section className="mb-6 max-w-xl space-y-2" aria-label={`Message for the host of ${message.title}`}>
          <textarea
            readOnly
            aria-label="Message for the host"
            className="min-h-56 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm"
            value={message.text}
            onFocus={(e) => e.target.select()}
          />
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void navigator.clipboard.writeText(message.text)}>
              Copy
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMessage(undefined)}>
              Close
            </Button>
          </div>
        </section>
      )}
      <DataTable
        columns={columns}
        rows={data?.events}
        loading={loading}
        rowKey={(e) => e.eventId}
        empty="Nobody has said I'm coming yet. Add an event with no booking page from Events, and answers show up here."
      />
    </>
  );
}

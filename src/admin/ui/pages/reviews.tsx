import { useState } from "react";
import { type Column, DataTable } from "@/components/data-table";
import { ErrorAlert, PageHeader } from "@/components/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { request, useApi } from "../api";
import { istTime } from "../lib/format";
import type { ReviewsResponse } from "../types";

type Row = ReviewsResponse["reviews"][number];

const FILTERS = ["", "visible", "hidden", "removed"] as const;

/**
 * Member reviews, newest first. The operator hides, removes or restores one (each is an operator_action row) and enters the
 * host's one reply on the host's behalf. The operator never writes a review.
 */
export function ReviewsPage() {
  const [state, setState] = useState<(typeof FILTERS)[number]>("");
  const { data, error, loading, reload } = useApi<ReviewsResponse>(state ? `/api/reviews?state=${state}` : "/api/reviews");
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string>();

  const act = async (path: string, body?: unknown) => {
    setFailure(undefined);
    try {
      await request(path, { method: "POST", body });
      reload();
      return true;
    } catch (caught) {
      setFailure(caught instanceof Error ? caught.message : String(caught));
      return false;
    }
  };

  const columns: Column<Row>[] = [
    { header: "Event", cell: (r) => <span className="font-medium">{r.eventTitle}</span>, className: "max-w-48 truncate" },
    { header: "Rating", cell: (r) => `${r.rating}/5` },
    { header: "Newcomer-friendly", cell: (r) => r.newcomerFriendly },
    { header: "Text", cell: (r) => r.body ?? <span className="text-muted-foreground">none</span>, className: "max-w-80 whitespace-normal" },
    { header: "Member", cell: (r) => <span className="font-mono text-xs">{r.memberId}</span> },
    { header: "Written (IST)", cell: (r) => istTime(r.createdAt), className: "whitespace-nowrap" },
    {
      header: "State",
      cell: (r) => <Badge variant={r.state === "visible" ? "default" : r.state === "hidden" ? "secondary" : "outline"}>{r.state}</Badge>,
    },
    {
      header: "",
      cell: (r) => (
        <div className="flex gap-1">
          {r.state !== "hidden" && (
            <Button size="sm" variant="outline" onClick={() => void act(`/api/reviews/${r.id}/hide`)}>
              Hide
            </Button>
          )}
          {r.state !== "removed" && (
            <Button size="sm" variant="outline" onClick={() => void act(`/api/reviews/${r.id}/remove`)}>
              Remove
            </Button>
          )}
          {r.state !== "visible" && (
            <Button size="sm" variant="outline" onClick={() => void act(`/api/reviews/${r.id}/restore`)}>
              Restore
            </Button>
          )}
        </div>
      ),
    },
    {
      header: "Host reply",
      className: "min-w-64 whitespace-normal",
      cell: (r) =>
        r.hostReply ?? (
          <form
            className="flex gap-1"
            onSubmit={(event) => {
              event.preventDefault();
              void act(`/api/reviews/${r.id}/reply`, { reply: replies[r.id] ?? "" }).then((done) => {
                if (done) setReplies((all) => ({ ...all, [r.id]: "" }));
              });
            }}
          >
            <Input
              aria-label="Host reply"
              placeholder="The host's words"
              value={replies[r.id] ?? ""}
              onChange={(e) => setReplies((all) => ({ ...all, [r.id]: e.target.value }))}
            />
            <Button size="sm" type="submit" disabled={!replies[r.id]?.trim()}>
              Reply
            </Button>
          </form>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Reviews"
        description="Reviews from members who said they went. Hidden and removed reviews never show on a page or in a rating."
      />
      {error && <ErrorAlert error={error} />}
      {failure && <ErrorAlert error={failure} title="Could not change the review" />}
      <div className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map((value) => (
          <Button key={value || "all"} size="sm" variant={state === value ? "default" : "outline"} onClick={() => setState(value)}>
            {value || "all"}
          </Button>
        ))}
      </div>
      <DataTable columns={columns} rows={data?.reviews} loading={loading} rowKey={(r) => r.id} empty="No reviews yet." />
    </>
  );
}

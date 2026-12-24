import { useState } from "react";
import { type Column, DataTable } from "@/components/data-table";
import { ErrorAlert, PageHeader } from "@/components/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { request, useApi } from "../api";
import { istTime } from "../lib/format";
import type { ReelsResponse } from "../types";

type Row = ReelsResponse["reels"][number];

/** Reels on the app's feed. The operator adds one by the show's event id and the Instagram link, and takes one down. */
export function ReelsPage() {
  const { data, error, loading, reload } = useApi<ReelsResponse>("/api/reels");
  const [eventId, setEventId] = useState("");
  const [link, setLink] = useState("");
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
    {
      header: "Reel",
      cell: (r) => (
        <a
          href={`https://www.instagram.com/reel/${r.shortcode}/`}
          target="_blank"
          rel="noreferrer"
          className="underline-offset-4 hover:underline"
        >
          {r.shortcode}
        </a>
      ),
    },
    { header: "Show", cell: (r) => <span className="font-medium">{r.title}</span>, className: "max-w-64 truncate" },
    { header: "Starts (IST)", cell: (r) => istTime(r.startsAt), className: "whitespace-nowrap" },
    {
      header: "State",
      cell: (r) =>
        r.unpublishedAt ? (
          <Badge variant="outline">taken down</Badge>
        ) : r.onFeed ? (
          <Badge>on the feed</Badge>
        ) : (
          <Badge variant="secondary">show over or not listed</Badge>
        ),
    },
    { header: "Saves", cell: (r) => r.saves },
    {
      header: "",
      cell: (r) =>
        r.unpublishedAt ? null : (
          <Button size="sm" variant="outline" onClick={() => void act(`/api/reels/${r.id}/unpublish`)}>
            Take down
          </Button>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Reels"
        description="Instagram reels on the app's feed, newest first. A reel shows while its show is listed and still to come."
      />
      {error && <ErrorAlert error={error} />}
      {failure && <ErrorAlert error={failure} title="Could not change the reel" />}
      <form
        className="mb-4 flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void act("/api/reels", { eventId, link }).then((done) => {
            if (done) setLink("");
          });
        }}
      >
        <Input
          aria-label="Event id"
          placeholder="Event id"
          value={eventId}
          onChange={(e) => setEventId(e.target.value)}
          className="max-w-60"
        />
        <Input
          aria-label="Instagram link"
          placeholder="https://www.instagram.com/reel/..."
          value={link}
          onChange={(e) => setLink(e.target.value)}
          className="max-w-sm"
        />
        <Button type="submit" disabled={!eventId.trim() || !link.trim()}>
          Add reel
        </Button>
      </form>
      <DataTable columns={columns} rows={data?.reels} loading={loading} rowKey={(r) => r.id} empty="No reels yet." />
    </>
  );
}

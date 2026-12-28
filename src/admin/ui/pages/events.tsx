import { useEffect, useState } from "react";
import { type Column, DataTable } from "@/components/data-table";
import { ManualEventDialog } from "@/components/manual-event";
import { ErrorAlert, PageHeader } from "@/components/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { request, useApi } from "../api";
import { istTime, price } from "../lib/format";
import { navigate, useLocation } from "../router";
import type { EventDetail, EventRow, EventsResponse, SourcesResponse } from "../types";

const PAGE_SIZE = 50;
const ALL = "all";

/** The URL query is the filter state, so a view can be shared. Empty values drop out of it. */
function withParams(current: URLSearchParams, changes: Record<string, string | undefined>, keepPage = false): string {
  const next = new URLSearchParams(current);
  for (const [key, value] of Object.entries(changes)) {
    if (value) next.set(key, value);
    else next.delete(key);
  }
  if (!keepPage) next.delete("page");
  const query = next.toString();
  return `/events${query ? `?${query}` : ""}`;
}

const ListedBadge = ({ listed }: { listed: boolean }) =>
  listed ? (
    <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">Listed</Badge>
  ) : (
    <Badge variant="outline">Hidden</Badge>
  );

export function EventsPage() {
  const { search } = useLocation();
  const apiQuery = new URLSearchParams(search);
  apiQuery.delete("event");
  apiQuery.set("pageSize", String(PAGE_SIZE));
  const { data, error, loading, reload } = useApi<EventsResponse>(`/api/events?${apiQuery}`);
  const { data: sources } = useApi<SourcesResponse>("/api/sources");
  const [added, setAdded] = useState(0);

  const set = (changes: Record<string, string | undefined>) => navigate(withParams(search, changes), { replace: true });

  const columns: Column<EventRow>[] = [
    { header: "Title", cell: (event) => <span className="font-medium">{event.title}</span>, className: "max-w-72 truncate" },
    { header: "Start (IST)", cell: (event) => istTime(event.startsAt), className: "whitespace-nowrap" },
    {
      header: "Venue",
      cell: (event) => event.venueName ?? <span className="text-muted-foreground">none</span>,
      className: "max-w-48 truncate",
    },
    { header: "Area", cell: (event) => event.area },
    { header: "Category", cell: (event) => event.category },
    { header: "Source", cell: (event) => event.source },
    { header: "Price", cell: (event) => price(event) },
    { header: "", cell: (event) => <ListedBadge listed={event.listed} /> },
    { header: "Book taps", cell: (event) => event.bookTaps },
    { header: "Said booked", cell: (event) => event.saidBooked },
  ];

  const page = data?.page ?? 1;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const selected = search.get("event");

  return (
    <>
      <PageHeader title="Events" description="Every event in the database, with the reason it is or is not public." />
      <div className="mb-4">
        {/* A new key after each save, so the next event starts from an empty form. */}
        <ManualEventDialog
          key={added}
          saved={() => {
            setAdded(added + 1);
            reload();
          }}
        />
      </div>
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <SearchBox value={search.get("q") ?? ""} onCommit={(q) => set({ q })} />
        <Filter
          label="Source"
          value={search.get("source")}
          onChange={(source) => set({ source })}
          options={sources?.sources.map((s) => s.name) ?? []}
        />
        <Filter
          label="Status"
          value={search.get("status")}
          onChange={(status) => set({ status })}
          options={["active", "delisted", "cancelled"]}
        />
        <Filter
          label="Visibility"
          value={search.get("visibility")}
          onChange={(visibility) => set({ visibility })}
          options={["listed", "hidden"]}
        />
        <TextFilter label="Category" value={search.get("category") ?? ""} onCommit={(category) => set({ category })} />
        <TextFilter label="Area" value={search.get("area") ?? ""} onCommit={(area) => set({ area })} />
        <label className="grid gap-1 text-xs">
          From
          <Input type="date" className="w-36" value={search.get("from") ?? ""} onChange={(e) => set({ from: e.target.value })} />
        </label>
        <label className="grid gap-1 text-xs">
          To
          <Input type="date" className="w-36" value={search.get("to") ?? ""} onChange={(e) => set({ to: e.target.value })} />
        </label>
        {search.toString() && (
          <Button variant="ghost" onClick={() => navigate("/events", { replace: true })}>
            Clear
          </Button>
        )}
      </div>

      {error && <ErrorAlert error={error} />}
      <DataTable
        columns={columns}
        rows={data?.events}
        loading={loading}
        rowKey={(event) => event.id}
        onRowClick={(event) => navigate(withParams(search, { event: event.id }, true))}
        empty={
          search.toString()
            ? "No events match these filters. Clear them to see everything."
            : "No events yet. Run a sync from Runs and they will appear here."
        }
      />
      {data && data.total > 0 && (
        <div className="mt-3 flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            {data.total} events, page {page} of {pages}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => navigate(withParams(search, { page: String(page - 1) }, true))}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= pages}
              onClick={() => navigate(withParams(search, { page: String(page + 1) }, true))}
            >
              Next
            </Button>
          </div>
        </div>
      )}
      <EventSheet
        id={selected}
        onClose={() => navigate(withParams(search, { event: undefined }, true))}
        onOpen={(id) => navigate(withParams(search, { event: id }, true))}
        onSaved={reload}
      />
    </>
  );
}

function Filter({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | undefined) => void;
  options: string[];
}) {
  return (
    <label className="grid gap-1 text-xs">
      {label}
      <Select value={value ?? ALL} onValueChange={(next) => onChange(next === ALL ? undefined : next)}>
        <SelectTrigger className="w-36">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>All</SelectItem>
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}

/** A text box that writes to the URL on Enter or blur, so typing does not refetch on every key. */
function TextFilter({ label, value, onCommit }: { label: string; value: string; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => draft !== value && onCommit(draft.trim());
  return (
    <label className="grid gap-1 text-xs">
      {label}
      <Input
        className="w-32"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
      />
    </label>
  );
}

const SearchBox = ({ value, onCommit }: { value: string; onCommit: (value: string) => void }) => (
  <div className="grid gap-1 text-xs">
    <TextFilter label="Title or venue" value={value} onCommit={onCommit} />
  </div>
);

function EventSheet({
  id,
  onClose,
  onOpen,
  onSaved,
}: {
  id: string | null;
  onClose: () => void;
  onOpen: (id: string) => void;
  onSaved: () => void;
}) {
  const { data, error, reload } = useApi<EventDetail>(id ? `/api/events/${encodeURIComponent(id)}` : null);
  const event = data?.event as Record<string, unknown> | undefined;
  return (
    <Sheet open={id !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{event ? String(event.title) : "Event"}</SheetTitle>
          <SheetDescription>
            {event ? `${istTime(String(event.starts_at))} at ${event.venue_name ?? "no venue"}` : "Loading..."}
          </SheetDescription>
        </SheetHeader>
        {error && <ErrorAlert error={error} />}
        {data && event && (
          <div className="space-y-5 px-4 pb-6 text-sm">
            {event.source === "manual" && event.state !== "cancelled" && (
              <ManualEventDialog
                key={String(event.updated_at)}
                event={event}
                saved={() => {
                  reload();
                  onSaved();
                }}
              />
            )}
            <CallOff
              key={`${String(event.id)}-${String(event.state)}`}
              id={String(event.id)}
              isOff={event.state === "cancelled"}
              toTell={data.toTell}
              saved={() => {
                reload();
                onSaved();
              }}
            />
            <section>
              <h3 className="mb-1 font-semibold">Visibility</h3>
              {data.listed ? (
                <ListedBadge listed />
              ) : (
                <ul className="list-disc space-y-1 pl-5">
                  {data.hiddenReasons.map((reason) => (
                    <li key={reason}>
                      {reason.startsWith("duplicate of ") ? (
                        <>
                          duplicate of{" "}
                          <button
                            type="button"
                            className="underline underline-offset-4"
                            onClick={() => onOpen(reason.slice("duplicate of ".length))}
                          >
                            {reason.slice("duplicate of ".length)}
                          </button>
                        </>
                      ) : (
                        reason
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section>
              <h3 className="mb-1 font-semibold">Listings</h3>
              <ul className="space-y-1">
                {data.listings.map((listing) => (
                  <li key={listing.id}>
                    <a className="underline underline-offset-4" href={listing.url} target="_blank" rel="noreferrer">
                      {listing.title}
                    </a>
                    <span className="text-muted-foreground">
                      {" "}
                      {listing.source}
                      {listing.isPrimary === 1 ? ", primary" : ""}
                      {listing.status !== "active" ? `, ${listing.status}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h3 className="mb-1 font-semibold">Source</h3>
              <a className="break-all underline underline-offset-4" href={String(event.booking_url)} target="_blank" rel="noreferrer">
                {String(event.booking_url)}
              </a>
              <p className="text-muted-foreground">
                {String(event.source)} / {String(event.source_event_id)}
              </p>
            </section>
            <section>
              <h3 className="mb-1 font-semibold">Raw payload{data.rawPayload ? ` (fetched ${istTime(data.rawPayload.fetchedAt)})` : ""}</h3>
              {data.rawPayload ? (
                <pre className="bg-muted max-h-96 overflow-auto rounded-md p-3 text-xs">
                  {typeof data.rawPayload.body === "string" ? data.rawPayload.body : JSON.stringify(data.rawPayload.body, null, 2)}
                </pre>
              ) : (
                <p className="text-muted-foreground">No raw payload is stored for this event.</p>
              )}
            </section>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** Calls the event off after a second click that says who will hear of it, or undoes it. */
function CallOff({ id, isOff, toTell, saved }: { id: string; isOff: boolean; toTell: number | null; saved: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  if (!isOff && toTell === null) return null;
  const members = toTell === 1 ? "1 member" : `${toTell ?? 0} members`;

  const send = async (verb: "call-off" | "call-off-undo") => {
    setBusy(true);
    setFailure(undefined);
    try {
      await request(`/api/events/${encodeURIComponent(id)}/${verb}`, { method: "POST" });
      saved();
    } catch (caught) {
      setFailure(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <section className="space-y-2">
      <h3 className="font-semibold">Called off</h3>
      {failure && <ErrorAlert error={failure} title="Could not change the event" />}
      <p className="text-muted-foreground">
        {isOff
          ? "This event is called off. It is in no list, and syncs leave it alone. Undo within 5 minutes and nobody hears of it. Later, the members we told hear that it is on again."
          : `For an event that will not happen, on any site or added here. ${members} who saved it, are coming, are going alone or booked will be told in about 5 minutes. You can undo it.`}
      </p>
      {isOff ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => send("call-off-undo")}>
          Undo
        </Button>
      ) : (
        <div className="flex gap-2">
          <Button
            size="sm"
            variant={confirming ? "destructive" : "outline"}
            disabled={busy}
            onClick={() => (confirming ? send("call-off") : setConfirming(true))}
          >
            {confirming ? `Call it off and tell ${members}` : "Called off"}
          </Button>
          {confirming && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
              Keep it
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

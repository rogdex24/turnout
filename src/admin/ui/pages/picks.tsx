import {
  EDITION_INTRO_MAX,
  EDITION_LINE_MAX,
  EDITION_MAX_ITEMS,
  EDITION_MIN_ITEMS,
  EDITION_TITLE_MAX,
  editionTitle,
} from "@turnout/contract/editions";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { type Column, DataTable } from "@/components/data-table";
import { ErrorAlert, PageHeader } from "@/components/page";
import { PostKit } from "@/components/post-kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { istCalendarDate, startOfDayIst, weekendRangeIst } from "../../../utils/time";
import { request, useApi } from "../api";
import { dayName, istTime } from "../lib/format";
import type { Edition, EditionsResponse, EventRow, EventsResponse } from "../types";

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  // biome-ignore lint/a11y/noLabelWithoutControl: every caller passes the control as children, which the rule cannot see.
  <label className="grid gap-1 text-xs">
    {label}
    {children}
  </label>
);

const TEXTAREA = "min-h-16 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm";
const LINE_RULE = "A line describes the event and why it suits someone coming alone. It never says or hints that we have been.";
const COLLECTION_RULE = "For a festival's gatherings, each host must have agreed to be listed here before you publish.";

const dates = (first: string, last: string) => (first === last ? dayName(first) : `${dayName(first)} to ${dayName(last)}`);
const nameOf = (edition: Edition) =>
  editionTitle(
    { title: edition.title, first_day: edition.firstDay, last_day: edition.lastDay },
    edition.items.filter((item) => item.leftOut === null).length,
  );

interface PickDraft {
  eventId: string;
  line: string;
  title: string;
  startsAt: string;
  venueName: string | null;
}

/** Listed events inside the edition's dates that have not started, soonest first. */
function FindEvents({ from, to, taken, onAdd }: { from: string; to: string; taken: Set<string>; onAdd: (event: EventRow) => void }) {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const query = new URLSearchParams({ visibility: "listed", from, to, pageSize: "200", ...(q && { q }) });
  const { data, error, loading } = useApi<EventsResponse>(from && to && from <= to ? `/api/events?${query}` : null);
  // The server's rule: one with only a date is still to come until its day is over.
  const now = new Date();
  const today = startOfDayIst(istCalendarDate(now));
  const events = data?.events
    .filter(({ startsAt, timeKind }) => (timeKind === "date-only" ? startsAt >= today : startsAt >= now.toISOString()))
    .reverse();
  const columns: Column<EventRow>[] = [
    { header: "Starts (IST)", cell: (event) => istTime(event.startsAt), className: "whitespace-nowrap" },
    { header: "Event", cell: (event) => <span className="font-medium">{event.title}</span>, className: "max-w-72 truncate" },
    { header: "Venue", cell: (event) => event.venueName ?? "-", className: "max-w-48 truncate" },
    {
      header: "",
      className: "text-right",
      cell: (event) => (
        <Button size="sm" variant="outline" disabled={taken.has(event.id)} onClick={() => onAdd(event)} aria-label={`Add ${event.title}`}>
          {taken.has(event.id) ? "Added" : "Add"}
        </Button>
      ),
    },
  ];
  return (
    <section>
      <h3 className="mt-6 mb-2 font-medium">Find events in these dates</h3>
      <form
        className="mb-2 flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setQ(text.trim());
        }}
      >
        <Field label="Title or venue">
          <Input className="w-64" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      {error && <ErrorAlert error={error} />}
      {data && data.total > data.events.length && (
        <p className="mb-2 text-sm text-muted-foreground">{`Showing the last ${data.events.length} of ${data.total}. Search to see the rest.`}</p>
      )}
      <div className="max-h-96 overflow-y-auto">
        <DataTable columns={columns} rows={events} loading={loading} rowKey={(event) => event.id} empty="No listed events to come here." />
      </div>
    </section>
  );
}

function PickRow({
  item,
  number,
  last,
  leftOut,
  onLine,
  onMove,
  onRemove,
}: {
  item: PickDraft;
  number: number;
  last: boolean;
  leftOut: string | null;
  onLine: (line: string) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  return (
    <li className="grid gap-2 rounded-md border p-3">
      <div className="flex items-start gap-2">
        <span className="w-5 font-medium tabular-nums">{number}</span>
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium">{item.title}</p>
          <p className="text-muted-foreground">{[istTime(item.startsAt), item.venueName].filter(Boolean).join(", ")}</p>
          {leftOut && <Badge variant="outline">{`Not shown: ${leftOut}`}</Badge>}
        </div>
        <Button size="icon" variant="ghost" disabled={number === 1} onClick={() => onMove(-1)} aria-label={`Move ${item.title} up`}>
          <ArrowUp />
        </Button>
        <Button size="icon" variant="ghost" disabled={last} onClick={() => onMove(1)} aria-label={`Move ${item.title} down`}>
          <ArrowDown />
        </Button>
        <Button size="icon" variant="ghost" onClick={onRemove} aria-label={`Take ${item.title} out`}>
          <X />
        </Button>
      </div>
      <Field label={`The line, ${item.line.length} of ${EDITION_LINE_MAX}`}>
        <textarea className={TEXTAREA} value={item.line} maxLength={EDITION_LINE_MAX} onChange={(e) => onLine(e.target.value)} />
      </Field>
    </li>
  );
}

function Editor({
  edition,
  stale,
  site,
  colors,
  act,
  onChanged,
}: Pick<EditionsResponse, "site" | "colors"> & {
  edition: Edition;
  /** Whether `edition` may be from before the last save: the reload has not answered, or it failed. */
  stale: boolean;
  /** Whether it holds anything that is not saved. */
  onChanged: (changed: boolean) => void;
  act: (work: () => Promise<unknown>, done?: string, gone?: boolean) => Promise<boolean>;
}) {
  const [title, setTitle] = useState(edition.title ?? "");
  const [intro, setIntro] = useState(edition.intro ?? "");
  const [firstDay, setFirstDay] = useState(edition.firstDay);
  const [lastDay, setLastDay] = useState(edition.lastDay);
  const [items, setItems] = useState<PickDraft[]>(() =>
    edition.items.map(({ eventId, line, title, startsAt, venueName }) => ({ eventId, line, title, startsAt, venueName })),
  );
  const [confirming, setConfirming] = useState(false);
  const body = { title, intro, firstDay, lastDay, items: items.map(({ eventId, line }) => ({ eventId, line })) };
  const [saved, setSaved] = useState(() => JSON.stringify(body));
  const changed = JSON.stringify(body) !== saved;
  useEffect(() => {
    onChanged(changed);
    return () => onChanged(false);
  }, [changed, onChanged]);
  const path = `/api/editions/${edition.id}`;
  const most = EDITION_MAX_ITEMS[edition.kind];
  const leftOut = new Map(edition.items.map((item) => [item.eventId, item.leftOut]));
  const shown = items.filter((item) => !leftOut.get(item.eventId));

  const move = (index: number, by: -1 | 1) =>
    setItems((current) => {
      const next = [...current];
      const [item] = next.splice(index, 1);
      if (item) next.splice(index + by, 0, item);
      return next;
    });

  return (
    <section className="mt-8">
      <h2 className="mb-1 font-medium">{`Edit ${nameOf(edition)}`}</h2>
      <p className="mb-3 text-sm text-muted-foreground">{edition.kind === "collection" ? `${LINE_RULE} ${COLLECTION_RULE}` : LINE_RULE}</p>
      <div className="flex flex-wrap items-end gap-2">
        {edition.kind === "collection" && (
          <Field label="Title">
            <Input className="w-64" value={title} maxLength={EDITION_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} />
          </Field>
        )}
        <Field label="First day">
          <Input type="date" value={firstDay} onChange={(e) => setFirstDay(e.target.value)} />
        </Field>
        <Field label="Last day">
          <Input type="date" value={lastDay} onChange={(e) => setLastDay(e.target.value)} />
        </Field>
      </div>
      <div className="mt-3 max-w-2xl">
        <Field label="Intro (optional)">
          <textarea className={TEXTAREA} value={intro} maxLength={EDITION_INTRO_MAX} onChange={(e) => setIntro(e.target.value)} />
        </Field>
        <h3 className="mt-6 mb-2 font-medium">{`Events, ${items.length} of ${most}`}</h3>
        {items.length === 0 && <p className="text-sm text-muted-foreground">Nothing picked yet. Add events from the list below.</p>}
        <ol className="grid gap-2">
          {items.map((item, index) => (
            <PickRow
              key={item.eventId}
              item={item}
              number={index + 1}
              last={index === items.length - 1}
              leftOut={leftOut.get(item.eventId) ?? null}
              onLine={(line) => setItems((all) => all.map((other) => (other.eventId === item.eventId ? { ...other, line } : other)))}
              onMove={(by) => move(index, by)}
              onRemove={() => setItems((all) => all.filter((other) => other.eventId !== item.eventId))}
            />
          ))}
        </ol>
      </div>
      {items.length < most && (
        <FindEvents
          from={firstDay}
          to={lastDay}
          taken={new Set(items.map((item) => item.eventId))}
          onAdd={({ id, title, startsAt, venueName }) => setItems((all) => [...all, { eventId: id, line: "", title, startsAt, venueName }])}
        />
      )}

      <h3 className="mt-6 mb-2 font-medium">Preview</h3>
      <div className="max-w-md rounded-md border p-4 text-sm">
        <p className="text-lg font-semibold">
          {editionTitle({ title: edition.kind === "weekly" ? null : title, first_day: firstDay, last_day: lastDay }, shown.length)}
        </p>
        <p className="text-muted-foreground">{firstDay && lastDay ? `${dates(firstDay, lastDay)}. Picked by hand.` : ""}</p>
        {intro && <p className="mt-2">{intro}</p>}
        <ol className="mt-3 grid gap-3">
          {shown.map((item, index) => (
            <li key={item.eventId}>
              <p className="text-base">{`${index + 1}. ${item.line || "No line yet"}`}</p>
              <p className="text-muted-foreground">{[item.title, istTime(item.startsAt), item.venueName].filter(Boolean).join(", ")}</p>
            </li>
          ))}
        </ol>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          disabled={!changed || items.some((item) => !item.line.trim())}
          onClick={async () => {
            const sent = JSON.stringify(body);
            if (await act(() => request(path, { method: "PUT", body }), "Saved.")) setSaved(sent);
          }}
        >
          Save
        </Button>
        {edition.state === "draft" ? (
          <>
            <Button
              variant="outline"
              disabled={changed || shown.length < EDITION_MIN_ITEMS}
              onClick={() => act(() => request(`${path}/publish`, { method: "POST" }), "Published.")}
            >
              Publish
            </Button>
            {confirming ? (
              <>
                <Button variant="destructive" onClick={() => act(() => request(path, { method: "DELETE" }), "Deleted.", true)}>
                  Confirm delete
                </Button>
                <Button variant="outline" onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
              </>
            ) : (
              <Button variant="outline" onClick={() => setConfirming(true)}>
                Delete draft
              </Button>
            )}
          </>
        ) : (
          <Button variant="outline" onClick={() => act(() => request(`${path}/unpublish`, { method: "POST" }), "Back to a draft.")}>
            Unpublish
          </Button>
        )}
        <span className="text-sm text-muted-foreground">
          {changed
            ? "Not saved yet."
            : edition.state === "draft" && shown.length < EDITION_MIN_ITEMS
              ? `It needs ${EDITION_MIN_ITEMS} listed events still to come before it can be published.`
              : ""}
        </span>
      </div>
      {changed ? (
        <p className="mt-8 text-sm text-muted-foreground">Save it to see the texts and slides to post.</p>
      ) : stale ? (
        <p className="mt-8 text-sm text-muted-foreground">The texts and slides to post show once this page has loaded what was saved.</p>
      ) : (
        shown.length > 0 && <PostKit edition={edition} site={site} colors={colors} />
      )}
    </section>
  );
}

/** The editions: the weekend's picks and collections. One is written here, then published to the app and the site. */
export function PicksPage() {
  const { data, error, loading, reload } = useApi<EditionsResponse>("/api/editions");
  const [weekend] = useState(() => weekendRangeIst(new Date()));
  const [kind, setKind] = useState<Edition["kind"]>("weekly");
  const [title, setTitle] = useState("");
  const [firstDay, setFirstDay] = useState(weekend.from);
  const [lastDay, setLastDay] = useState(weekend.to);
  const [open, setOpen] = useState<string>();
  /** Another edition would take the open one's place, and its lines with it. */
  const [unsaved, setUnsaved] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [done, setDone] = useState<string>();
  const edition = data?.editions.find((entry) => entry.id === open);

  const act = async (work: () => Promise<unknown>, message?: string, gone = false): Promise<boolean> => {
    setFailure(undefined);
    setDone(undefined);
    try {
      await work();
      setDone(message);
      if (gone) setOpen(undefined);
      reload();
      return true;
    } catch (caught) {
      setFailure(caught instanceof Error ? caught.message : String(caught));
      return false;
    }
  };

  const columns: Column<Edition>[] = [
    { header: "Edition", cell: (entry) => <span className="font-medium">{nameOf(entry)}</span>, className: "max-w-72 truncate" },
    { header: "Days", cell: (entry) => dates(entry.firstDay, entry.lastDay), className: "whitespace-nowrap" },
    { header: "Address", cell: (entry) => <code className="text-xs">/picks/{entry.slug}</code>, className: "max-w-56 truncate" },
    {
      header: "Shown",
      cell: (entry) => `${entry.items.filter((item) => item.leftOut === null).length} of ${entry.items.length}`,
      className: "text-right",
    },
    {
      header: "State",
      cell: (entry) => <Badge variant={entry.state === "published" ? "default" : "secondary"}>{entry.over ? "over" : entry.state}</Badge>,
    },
    {
      header: "",
      className: "text-right",
      cell: (entry) => (
        <Button size="sm" variant="outline" disabled={unsaved || entry.id === open} onClick={() => setOpen(entry.id)}>
          Open
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Picks"
        description={`A few events chosen for the weekend, each with one line. ${LINE_RULE} A week with no edition shows no card.`}
      />
      {(error || failure) && <ErrorAlert error={failure ?? error!} />}
      {done && (
        <p className="mb-4 text-sm text-muted-foreground" role="status">
          {done}
        </p>
      )}
      <form
        className="mb-4 flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void act(async () => {
            const { id } = await request<{ id: string }>("/api/editions", {
              method: "POST",
              body: { kind, title: kind === "weekly" ? "" : title, firstDay, lastDay },
            });
            setTitle("");
            setOpen(id);
          }, "Draft made.");
        }}
      >
        <Field label="Kind">
          <Select value={kind} onValueChange={(value) => setKind(value as Edition["kind"])}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="weekly">Weekend picks</SelectItem>
              <SelectItem value="collection">Collection</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        {kind === "collection" && (
          <Field label="Title">
            <Input className="w-64" value={title} maxLength={EDITION_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} required />
          </Field>
        )}
        <Field label="First day">
          <Input type="date" value={firstDay} onChange={(e) => setFirstDay(e.target.value)} required />
        </Field>
        <Field label="Last day">
          <Input type="date" value={lastDay} onChange={(e) => setLastDay(e.target.value)} required />
        </Field>
        <Button type="submit" disabled={unsaved || (kind === "collection" && !title.trim())}>
          New edition
        </Button>
        {unsaved && (
          <span className="text-sm text-muted-foreground">
            Not saved yet. Save this edition before you open or make another, or reload the page to drop the changes.
          </span>
        )}
      </form>
      <DataTable
        columns={columns}
        rows={data?.editions}
        loading={loading}
        rowKey={(entry) => entry.id}
        empty="No editions yet. Make one for this weekend with New edition."
      />
      {data && edition && (
        <Editor
          key={edition.id}
          edition={edition}
          stale={loading || error !== undefined}
          site={data.site}
          colors={data.colors}
          act={act}
          onChanged={setUnsaved}
        />
      )}
    </>
  );
}

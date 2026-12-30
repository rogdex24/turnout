import {
  PLACE_CHECK_DAYS,
  PLACE_KIND_LABELS,
  PLACE_KINDS,
  PLACE_NAME_MAX,
  PLACE_POINT_SOURCES,
  PLACE_TEXT_MAX,
} from "@turnout/contract/places";
import { type ReactNode, useEffect, useState } from "react";
import { type Column, DataTable } from "@/components/data-table";
import { ErrorAlert, PageHeader } from "@/components/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { istCalendarDate } from "../../../utils/time";
import { request, useApi } from "../api";
import { areaName } from "../lib/format";
import type { Place, PlacesResponse } from "../types";

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  // biome-ignore lint/a11y/noLabelWithoutControl: every caller passes the control as children, which the rule cannot see.
  <label className="grid gap-1 text-xs">
    {label}
    {children}
  </label>
);

const TEXTAREA = "min-h-16 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm";
const SELECT = "h-9 rounded-md border border-input bg-transparent px-3 text-sm";
const COPY_RULE =
  "Say what is there and what the place itself asks for. Nothing that reads as our visit or our advice, and no hours, fees or promises.";

const checkedWords = ({ daysSinceChecked: days }: Place) =>
  days === null ? "Never" : days === 0 ? "Today" : `${days} day${days === 1 ? "" : "s"} ago`;

interface Fields {
  name: string;
  kind: string;
  area: string;
  lat: string;
  lng: string;
  pointSource: string;
  line: string;
  alone: string;
  headsUp: string;
  officialUrl: string;
  checkedAt: string;
}

function Editor({
  place,
  areas,
  act,
  onChanged,
}: {
  place: Place;
  areas: readonly string[];
  /** Whether it holds anything that is not saved. */
  onChanged: (changed: boolean) => void;
  act: (work: () => Promise<unknown>, done?: string, gone?: boolean) => Promise<boolean>;
}) {
  const [fields, setFields] = useState<Fields>(() => ({
    name: place.name,
    kind: place.kind,
    area: place.area,
    lat: String(place.lat),
    lng: String(place.lng),
    pointSource: place.pointSource,
    line: place.line ?? "",
    alone: place.alone ?? "",
    headsUp: place.headsUp ?? "",
    officialUrl: place.officialUrl ?? "",
    checkedAt: place.checkedAt ?? "",
  }));
  const [saved, setSaved] = useState(() => JSON.stringify(fields));
  const [confirming, setConfirming] = useState(false);
  const changed = JSON.stringify(fields) !== saved;
  useEffect(() => {
    onChanged(changed);
    return () => onChanged(false);
  }, [changed, onChanged]);
  const path = `/api/places/${place.id}`;
  const set = (field: keyof Fields) => (event: { target: { value: string } }) =>
    setFields((all) => ({ ...all, [field]: event.target.value }));
  const words = (field: "line" | "alone" | "headsUp", label: string) => (
    <Field label={`${label}, ${fields[field].length} of ${PLACE_TEXT_MAX}`}>
      <textarea className={TEXTAREA} value={fields[field]} maxLength={PLACE_TEXT_MAX} onChange={set(field)} />
    </Field>
  );
  const choice = (field: "kind" | "area" | "pointSource", label: string, options: readonly (readonly [string, string])[]) => (
    <Field label={label}>
      <select className={SELECT} value={fields[field]} onChange={set(field)}>
        {options.map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
    </Field>
  );

  return (
    <section className="mt-8 max-w-2xl">
      <h2 className="mb-1 font-medium">{`Edit ${place.name}`}</h2>
      <p className="mb-3 text-sm text-muted-foreground">{COPY_RULE}</p>
      {place.photo ? (
        <figure className="mb-4">
          <img src={`${path}/photo`} alt={`The stored view of ${place.name}`} className="aspect-3/2 w-full rounded-md object-cover" />
          <figcaption className="mt-1 text-xs text-muted-foreground">
            {`Photo: ${place.photo.author}, `}
            <a className="underline" href={place.photo.licenceUrl} target="_blank" rel="noopener noreferrer">
              {place.photo.licence}
            </a>
            {". "}
            <a className="underline" href={place.photo.sourceUrl} target="_blank" rel="noopener noreferrer">
              Source
            </a>
          </figcaption>
        </figure>
      ) : (
        <p className="mb-4 text-sm text-muted-foreground">No photo yet. Run the import again: it fetches the ones that are missing.</p>
      )}
      <div className="grid gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Name">
            <Input className="w-64" value={fields.name} maxLength={PLACE_NAME_MAX} onChange={set("name")} />
          </Field>
          {choice(
            "kind",
            "Kind",
            PLACE_KINDS.map((kind) => [kind, PLACE_KIND_LABELS[kind]] as const),
          )}
          {choice(
            "area",
            "Area",
            areas.map((area) => [area, areaName(area)] as const),
          )}
        </div>
        {words("line", "The line")}
        {words("alone", "On your own: what one person can do there")}
        {words("headsUp", "Before you go (optional): what the place itself asks for")}
        <Field label="Official page (optional)">
          <Input type="url" value={fields.officialUrl} placeholder="https://" onChange={set("officialUrl")} />
        </Field>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Latitude">
            <Input className="w-32" inputMode="decimal" value={fields.lat} onChange={set("lat")} />
          </Field>
          <Field label="Longitude">
            <Input className="w-32" inputMode="decimal" value={fields.lng} onChange={set("lng")} />
          </Field>
          {choice(
            "pointSource",
            "Point from",
            PLACE_POINT_SOURCES.map((source) => [source, source] as const),
          )}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Facts last checked on">
            <Input type="date" value={fields.checkedAt} onChange={set("checkedAt")} />
          </Field>
          <Button variant="outline" onClick={() => setFields((all) => ({ ...all, checkedAt: istCalendarDate(new Date()) }))}>
            Checked today
          </Button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          disabled={!changed || !fields.name.trim()}
          onClick={async () => {
            const sent = JSON.stringify(fields);
            const body = { ...fields, lat: Number(fields.lat), lng: Number(fields.lng) };
            if (await act(() => request(path, { method: "PUT", body }), "Saved.")) setSaved(sent);
          }}
        >
          Save
        </Button>
        {place.state === "draft" ? (
          <>
            <Button
              variant="outline"
              disabled={changed || place.missing.length > 0}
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
            : place.state === "draft" && place.missing.length > 0
              ? `Before it can be published it needs ${place.missing.join(", ")}.`
              : ""}
        </span>
      </div>
    </section>
  );
}

/** The places: drafts from the import, checked here and then published to the app and the site. */
export function PlacesPage() {
  const { data, error, loading, reload } = useApi<PlacesResponse>("/api/places");
  const [open, setOpen] = useState<string>();
  /** Another place would take the open one's fields away. */
  const [unsaved, setUnsaved] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [done, setDone] = useState<string>();
  const place = data?.places.find((entry) => entry.id === open);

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

  const columns: Column<Place>[] = [
    { header: "Place", cell: (entry) => <span className="font-medium">{entry.name}</span>, className: "max-w-72 truncate" },
    { header: "Kind", cell: (entry) => PLACE_KIND_LABELS[entry.kind] },
    { header: "Area", cell: (entry) => areaName(entry.area) },
    { header: "Address", cell: (entry) => <code className="text-xs">/places/{entry.slug}</code>, className: "max-w-56 truncate" },
    {
      header: "Checked",
      className: "whitespace-nowrap",
      cell: (entry) => (
        <>
          {checkedWords(entry)} {entry.checkAgain && <Badge variant="outline">Check again</Badge>}
        </>
      ),
    },
    { header: "Photo", cell: (entry) => (entry.photo ? "Yes" : "None") },
    { header: "State", cell: (entry) => <Badge variant={entry.state === "published" ? "default" : "secondary"}>{entry.state}</Badge> },
    {
      header: "",
      className: "text-right",
      cell: (entry) => (
        <Button
          size="sm"
          variant="outline"
          disabled={unsaved || entry.id === open}
          onClick={() => setOpen(entry.id)}
          aria-label={`Open ${entry.name}`}
        >
          Open
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Places"
        description={`Somewhere to go alone on any day. The import makes drafts; publish one once you have checked its facts. A place is due again after ${PLACE_CHECK_DAYS} days.`}
      />
      {(error || failure) && <ErrorAlert error={failure ?? error!} />}
      {done && (
        <p className="mb-4 text-sm text-muted-foreground" role="status">
          {done}
        </p>
      )}
      {unsaved && (
        <p className="mb-4 text-sm text-muted-foreground">
          Save this place before you open another, or reload the page to drop the changes.
        </p>
      )}
      <DataTable
        columns={columns}
        rows={data?.places}
        loading={loading}
        rowKey={(entry) => entry.id}
        empty="No places yet. The places-import command makes drafts from the file."
      />
      {place && data && <Editor key={place.id} place={place} areas={data.areas} act={act} onChanged={setUnsaved} />}
    </>
  );
}

import { type ReactNode, useState } from "react";
import { type Column, DataTable } from "@/components/data-table";
import { EditDialog } from "@/components/edit-dialog";
import { ErrorAlert, PageHeader } from "@/components/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { WhatsAppMessage } from "@/components/whatsapp-message";
import { request, useApi } from "../api";
import { NONE } from "../lib/choice";
import { hostQuestions } from "../lib/host-questions";
import { Link } from "../router";
import type { EventDetail, Organiser, OrganisersResponse, Series } from "../types";

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  // biome-ignore lint/a11y/noLabelWithoutControl: every caller passes the control as children, which the rule cannot see.
  <label className="grid gap-1 text-xs">
    {label}
    {children}
  </label>
);

function Choice({
  value,
  onChange,
  options,
  none,
  className = "w-56",
}: {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  none?: string;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {none && <SelectItem value={NONE}>{none}</SelectItem>}
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const TEXTAREA = "min-h-20 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm";

/** The newcomer fields of one host, edited in a dialog. Every field is sent, so clearing one clears it. */
function EditOrganiser({ organiser, vocab, saved }: { organiser: Organiser; vocab: OrganisersResponse; saved: () => void }) {
  const [name, setName] = useState(organiser.name);
  const [instagram, setInstagram] = useState(organiser.instagram ?? "");
  const [website, setWebsite] = useState(organiser.website ?? "");
  const [isPartner, setIsPartner] = useState(organiser.isPartner);
  const [newcomerNote, setNewcomerNote] = useState(organiser.newcomerNote ?? "");
  const [skillLevel, setSkillLevel] = useState<string>(organiser.skillLevel ?? NONE);
  const [whatToBring, setWhatToBring] = useState(organiser.whatToBring ?? "");
  const [typicalSize, setTypicalSize] = useState<string>(organiser.typicalSize ?? NONE);
  const [languages, setLanguages] = useState(organiser.languages.join(", "));
  const [food, setFood] = useState<string>(organiser.food ?? NONE);
  const [alcohol, setAlcohol] = useState<string>(organiser.alcohol ?? NONE);
  const [takingPart, setTakingPart] = useState<string>(organiser.takingPart ?? NONE);
  const [findUs, setFindUs] = useState(organiser.findUs ?? "");
  const [findUsPlace, setFindUsPlace] = useState(
    organiser.findUsVenueId ?? (organiser.places.length === 1 ? organiser.places[0]!.value : NONE), // the length says it is there
  );
  return (
    <EditDialog
      trigger="Edit"
      title={`Edit ${organiser.name}`}
      description="What a newcomer reads on the event and host pages. Sync never changes these."
      path={`/api/organisers/${organiser.id}`}
      disabled={!name.trim() || (findUs.trim() !== "" && findUsPlace === NONE)}
      saved={saved}
      body={() => ({
        name,
        instagram,
        website,
        isPartner,
        newcomerNote,
        skillLevel: skillLevel === NONE ? null : skillLevel,
        whatToBring,
        typicalSize: typicalSize === NONE ? null : typicalSize,
        languages: languages
          .split(",")
          .map((language) => language.trim())
          .filter(Boolean),
        food: food === NONE ? null : food,
        alcohol: alcohol === NONE ? null : alcohol,
        takingPart: takingPart === NONE ? null : takingPart,
        findUs: findUs.trim() ? { line: findUs, venueId: findUsPlace } : null,
      })}
    >
      <Field label="Name">
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Instagram handle">
        <Input value={instagram} onChange={(e) => setInstagram(e.target.value)} placeholder="handle, without @" />
      </Field>
      <Field label="Website">
        <Input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://" />
      </Field>
      <div className="flex items-center gap-2 text-xs">
        <Checkbox id={`partner-${organiser.id}`} checked={isPartner} onCheckedChange={(checked) => setIsPartner(checked === true)} />
        <label htmlFor={`partner-${organiser.id}`}>Partner host</label>
      </div>
      <Field label="Going alone (what happens when a newcomer arrives)">
        <textarea className={TEXTAREA} value={newcomerNote} onChange={(e) => setNewcomerNote(e.target.value)} />
      </Field>
      <Field label="Skill level">
        <Choice value={skillLevel} onChange={setSkillLevel} options={vocab.skillLevels} none="Not set" />
      </Field>
      <Field label="What to bring">
        <Input value={whatToBring} onChange={(e) => setWhatToBring(e.target.value)} />
      </Field>
      <Field label="Typical size">
        <Choice value={typicalSize} onChange={setTypicalSize} options={vocab.typicalSizes} none="Not set" />
      </Field>
      <Field label="Languages, comma separated">
        <Input value={languages} onChange={(e) => setLanguages(e.target.value)} placeholder="English, Telugu" />
      </Field>
      <Field label="Food">
        <Choice value={food} onChange={setFood} options={vocab.foods} none="Not asked yet" />
      </Field>
      <Field label="Alcohol">
        <Choice value={alcohol} onChange={setAlcohol} options={vocab.alcohols} none="Not asked yet" />
      </Field>
      <Field label="Taking part">
        <Choice value={takingPart} onChange={setTakingPart} options={vocab.takingParts} none="Not asked yet" />
      </Field>
      <Field label="How to find them at the door, in one line. Everyone can see it, so no phone number or email">
        <Input value={findUs} maxLength={120} onChange={(e) => setFindUs(e.target.value)} placeholder="The long table by the yellow lamp" />
      </Field>
      <Field label="The place that line is about. Their events anywhere else do not show it">
        <Choice value={findUsPlace} onChange={setFindUsPlace} options={organiser.places} none="Pick the place" />
      </Field>
      <section>
        <h3 className="mb-1 text-xs">Questions to send the host</h3>
        <WhatsAppMessage text={hostQuestions(organiser.name)} label="Copy questions for the host" />
      </section>
    </EditDialog>
  );
}

export function OrganisersPage() {
  const { data, error, loading, reload } = useApi<OrganisersResponse>("/api/organisers");
  const [failure, setFailure] = useState<string>();
  const [done, setDone] = useState<string>();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [seriesHost, setSeriesHost] = useState(NONE);
  const [seriesTitle, setSeriesTitle] = useState("");
  const [seriesRule, setSeriesRule] = useState("");
  const [eventId, setEventId] = useState("");
  const [eventHost, setEventHost] = useState(NONE);
  const [eventSeries, setEventSeries] = useState(NONE);
  const [eventNote, setEventNote] = useState("");
  const [eventFindUs, setEventFindUs] = useState("");
  /** The event the fields below its id were read from. They are saved together, so nothing is saved over an event that was not read. */
  const [readFrom, setReadFrom] = useState<{ id: string; title: string }>();
  const openEvent = readFrom?.id === eventId.trim() ? readFrom : undefined;

  const act = async (work: () => Promise<unknown>, message?: string) => {
    setFailure(undefined);
    setDone(undefined);
    try {
      await work();
      setDone(message);
      reload();
    } catch (caught) {
      setFailure(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const readEvent = async () => {
    const detail = await request<EventDetail>(`/api/events/${encodeURIComponent(eventId.trim())}`);
    const event = detail.event as Record<string, unknown>;
    const text = (key: string) => String(event[key] ?? "");
    setEventHost(text("organiser_id") || NONE);
    setEventSeries(text("series_id") || NONE);
    setEventNote(text("newcomer_note"));
    setEventFindUs(text("find_us"));
    setReadFrom({ id: text("id"), title: text("title") });
  };

  const hosts = (data?.organisers ?? []).map((organiser) => ({ value: organiser.id, label: organiser.name }));
  const hostName = new Map(hosts.map((host) => [host.value, host.label]));

  const organiserColumns: Column<Organiser>[] = [
    {
      header: "Name",
      cell: (organiser) => (
        <span className="inline-flex items-center gap-2 font-medium">
          {organiser.name}
          {organiser.isPartner && <Badge variant="secondary">partner</Badge>}
        </span>
      ),
      className: "max-w-56 whitespace-normal",
    },
    { header: "Slug", cell: (organiser) => <code className="text-xs">/o/{organiser.slug}</code>, className: "max-w-48 truncate" },
    { header: "Newcomer note", cell: (organiser) => organiser.newcomerNote ?? "-", className: "max-w-64 truncate" },
    {
      header: "How to find them",
      cell: (organiser) => (
        <div className="space-y-1">
          <div>{organiser.findUs ?? "-"}</div>
          {organiser.findUs && (
            <div className="text-muted-foreground text-xs">
              At {organiser.places.find((place) => place.value === organiser.findUsVenueId)?.label}
            </div>
          )}
          {organiser.findUsStale && (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">Ask again</Badge>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  act(
                    () => request(`/api/organisers/${organiser.id}/find-us-checked`, { method: "POST" }),
                    `Members see ${organiser.name}'s line again.`,
                  )
                }
              >
                Still right
              </Button>
            </div>
          )}
        </div>
      ),
      className: "max-w-64 whitespace-normal",
    },
    { header: "Upcoming events", cell: (organiser) => organiser.upcomingEvents, className: "text-right" },
    {
      header: "",
      className: "text-right",
      cell: (organiser) => (
        <div className="flex justify-end gap-1">
          <Button asChild size="sm" variant="outline">
            <Link to={`/numbers/${organiser.id}`}>Numbers</Link>
          </Button>
          {data && <EditOrganiser key={organiser.updatedAt} organiser={organiser} vocab={data} saved={reload} />}
        </div>
      ),
    },
  ];

  const seriesColumns: Column<Series>[] = [
    { header: "Title", cell: (series) => <span className="font-medium">{series.title}</span> },
    { header: "Host", cell: (series) => hostName.get(series.organiserId) ?? series.organiserId },
    { header: "Repeats", cell: (series) => series.ruleText ?? "-" },
    { header: "Upcoming events", cell: (series) => series.upcomingEvents, className: "text-right" },
    {
      header: "State",
      cell: (series) => (
        <Choice
          className="w-28"
          value={series.state}
          onChange={(state) => act(() => request(`/api/series/${series.id}`, { method: "PUT", body: { state } }))}
          options={(data?.seriesStates ?? []).map((state) => ({ value: state, label: state }))}
        />
      ),
    },
  ];

  const seriesForHost = (data?.series ?? [])
    .filter((series) => series.organiserId === eventHost)
    .map((series) => ({ value: series.id, label: series.title }));

  return (
    <>
      <PageHeader
        title="Hosts"
        description="Organisers, their newcomer details and their series. Sync adds a host by name and never edits one; everything here is yours."
      />
      {(error || failure) && <ErrorAlert error={failure ?? error!} />}
      {done && <p className="mb-4 text-sm text-muted-foreground">{done}</p>}

      <form
        className="mb-4 flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void act(async () => {
            await request("/api/organisers", { method: "POST", body: { name, slug: slug.trim() || undefined } });
            setName("");
            setSlug("");
          }, "Host added.");
        }}
      >
        <Field label="Name">
          <Input className="w-56" value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label="Slug (optional, fixed once set)">
          <Input className="w-48" value={slug} onChange={(e) => setSlug(e.target.value)} />
        </Field>
        <Button type="submit" disabled={!name.trim()}>
          Add host
        </Button>
      </form>
      <DataTable
        columns={organiserColumns}
        rows={data?.organisers}
        loading={loading}
        rowKey={(organiser) => organiser.id}
        empty="No hosts yet. Sync adds one for each host name a source gives, or add one above."
      />

      <h2 className="mt-8 mb-2 font-medium">Series</h2>
      <form
        className="mb-4 flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void act(async () => {
            await request("/api/series", { method: "POST", body: { organiserId: seriesHost, title: seriesTitle, ruleText: seriesRule } });
            setSeriesTitle("");
            setSeriesRule("");
          }, "Series added.");
        }}
      >
        <Field label="Host">
          <Choice value={seriesHost} onChange={setSeriesHost} options={hosts} none="Pick a host" />
        </Field>
        <Field label="Title">
          <Input className="w-56" value={seriesTitle} onChange={(e) => setSeriesTitle(e.target.value)} required />
        </Field>
        <Field label="Repeats">
          <Input className="w-48" value={seriesRule} onChange={(e) => setSeriesRule(e.target.value)} placeholder="every Saturday, 4 pm" />
        </Field>
        <Button type="submit" disabled={seriesHost === NONE || !seriesTitle.trim()}>
          Add series
        </Button>
      </form>
      <DataTable
        columns={seriesColumns}
        rows={data?.series}
        loading={loading}
        rowKey={(series) => series.id}
        empty="No series yet. A series is one recurring event; its dates are events attached below."
      />

      <h2 className="mt-8 mb-2 font-medium">An event's host, note and how to find them</h2>
      <form
        className="mb-4 flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!openEvent) return void act(readEvent);
          void act(
            () =>
              request(`/api/events/${encodeURIComponent(openEvent.id)}/host`, {
                method: "PUT",
                body: {
                  organiserId: eventHost === NONE ? null : eventHost,
                  seriesId: eventSeries === NONE ? null : eventSeries,
                  newcomerNote: eventNote,
                  findUs: eventFindUs,
                },
              }),
            "Event updated.",
          );
        }}
      >
        <Field label="Event id">
          <Input
            className="w-64"
            value={eventId}
            onChange={(e) => {
              setEventId(e.target.value);
            }}
            required
          />
        </Field>
        {openEvent && (
          <>
            <p className="w-full text-sm font-medium">{openEvent.title}</p>
            <Field label="Host">
              <Choice
                value={eventHost}
                onChange={(value) => {
                  setEventHost(value);
                  setEventSeries(NONE);
                }}
                options={hosts}
                none="No host"
              />
            </Field>
            <Field label="Series">
              <Choice value={eventSeries} onChange={setEventSeries} options={seriesForHost} none="Not in a series" />
            </Field>
            <Field label="Newcomer note for this date (overrides the host's)">
              <Input className="w-80" value={eventNote} onChange={(e) => setEventNote(e.target.value)} />
            </Field>
            <Field label="How to find them on this date (overrides the host's)">
              <Input className="w-80" value={eventFindUs} maxLength={120} onChange={(e) => setEventFindUs(e.target.value)} />
            </Field>
          </>
        )}
        <Button type="submit" disabled={!eventId.trim()}>
          {openEvent ? "Save" : "Open"}
        </Button>
      </form>
    </>
  );
}

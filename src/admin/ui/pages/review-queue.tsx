import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { type Column, DataTable } from "@/components/data-table";
import { ManualEventDialog } from "@/components/manual-event";
import { ErrorAlert, PageHeader } from "@/components/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { istCalendarDate } from "../../../utils/time";
import { ApiError, request, useApi } from "../api";
import { dayName, istTime } from "../lib/format";
import type { PostsResponse, WaitingPost } from "../types";

type Decided = PostsResponse["decided"][number];
type PostDate = WaitingPost["dates"][number];

const eventPath = (id: string) => `/events?event=${encodeURIComponent(id)}`;

const NewTab = ({ href, children }: { href: string; children: ReactNode }) => (
  <a className="underline underline-offset-4" href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);

/** The caption as text, with the words the facts came from marked. */
function Caption({ post }: { post: WaitingPost }) {
  const { title, venue, address, price, link } = post.facts;
  const spans = [title, venue, address, price, link, ...post.dates.flatMap((date) => date.from)]
    .flatMap((words) => (words && words.words.length > 0 ? [{ from: words.at, to: words.at + words.words.length }] : []))
    .sort((a, b) => a.from - b.from);
  const parts: ReactNode[] = [];
  let at = 0;
  for (const { from, to } of spans) {
    if (to <= at) continue;
    const start = Math.max(from, at);
    parts.push(post.caption.slice(at, start));
    parts.push(
      <mark key={start} className="rounded-sm bg-chart-4/30 text-inherit">
        {post.caption.slice(start, to)}
      </mark>,
    );
    at = to;
  }
  parts.push(post.caption.slice(at));
  return <p className="whitespace-pre-wrap break-words text-sm">{post.caption.trim() ? parts : "No caption."}</p>;
}

const Warnings = ({ post }: { post: WaitingPost }) =>
  post.facts.warnings.length > 0 && (
    <ul aria-label="Check these" className="list-disc space-y-0.5 pl-5 text-destructive text-sm">
      {post.facts.warnings.map((warning) => (
        <li key={warning}>{warning}</li>
      ))}
    </ul>
  );

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <>
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="min-w-0 break-words">{children}</dd>
  </>
);

const when = (date: PostDate) => (date.startsAt === null ? dayName(date.day) : istTime(date.startsAt));

/** One waiting post: what it says, what we read in it, and the decision. */
function PostCard({ post, busy, moved, act }: { post: WaitingPost; busy: boolean; moved: () => void; act: (verb: string) => void }) {
  const { title, venue, address, price } = post.facts;
  const open = post.dates.filter((date) => !date.over && !date.added);
  const repeats = [...new Map(post.dates.flatMap((date) => date.repeats).map((event) => [event.id, event])).values()];

  const dialog = (date: PostDate | null, more: boolean) => (
    <ManualEventDialog
      // The form reads its start once, so it starts again when the post has moved on or the host's name is known.
      key={[date?.day, post.events.length, post.hostName].join("|")}
      event={{
        title: title?.value,
        starts_at: date?.startsAt,
        ends_at: date?.endsAt,
        venue_name: venue?.value,
        address: address?.value,
        // "other" says that nobody has chosen yet, and the form has its own start for that.
        category: post.category === "other" ? undefined : post.category,
        price_min: price?.value,
        is_free: price?.value === 0 ? 1 : 0,
        host: post.hostName,
        booking_url: post.link,
      }}
      post={{
        id: post.id,
        trigger: date !== null && open.length > 1 ? `Check and add ${when(date)}` : "Check and add",
        day: date !== null && date.startsAt === null ? date.day : null,
        more,
        aside: (
          <section aria-label="The post" className="max-h-56 space-y-2 overflow-y-auto rounded-md border bg-muted/50 p-3 md:max-h-[60vh]">
            <Warnings post={post} />
            <Caption post={post} />
          </section>
        ),
      }}
      saved={moved}
    />
  );

  return (
    <li data-post={post.id} className="scroll-mt-4">
      <Card>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <h2 className="flex flex-wrap items-baseline gap-x-2 font-medium">
              {post.host}
              <span className="font-normal text-muted-foreground text-xs">posted {dayName(istCalendarDate(new Date(post.postedAt)))}</span>
              <span className="font-normal text-xs">
                <NewTab href={post.url}>Open the post</NewTab>
              </span>
            </h2>
            <div className="max-h-72 overflow-y-auto">
              <Caption post={post} />
            </div>
          </div>
          <div className="min-w-0 space-y-3">
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <Fact label="Title">{title?.value ?? "Not found"}</Fact>
              <Fact label="When">
                {post.dates.length === 0
                  ? "No date found"
                  : post.dates.map((date) => (
                      <div key={date.day} className="flex flex-wrap items-center gap-x-2">
                        {when(date)}
                        {date.endsAt && ` to ${istTime(date.endsAt)}`}
                        {date.added && <Badge variant="secondary">added</Badge>}
                        {date.over && !date.added && <Badge variant="outline">over</Badge>}
                      </div>
                    ))}
              </Fact>
              <Fact label="Where">{[venue?.value, address?.value].filter(Boolean).join(", ") || "Not found"}</Fact>
              <Fact label="Price">{price === null ? "Not found" : price.value === 0 ? "Free" : `₹${price.value}`}</Fact>
              <Fact label="Host">{post.hostName}</Fact>
              <Fact label="Link">{post.link || "Not found"}</Fact>
            </dl>
            <Warnings post={post} />
            {repeats.length > 0 && (
              <section aria-label="Maybe listed already" className="space-y-0.5">
                <h3 className="font-medium">Maybe listed already</h3>
                <ul className="space-y-0.5">
                  {repeats.map((event) => (
                    <li key={event.id}>
                      <NewTab href={eventPath(event.id)}>{event.title}</NewTab>{" "}
                      <span className="text-muted-foreground">
                        {[event.timeKind === "date-only" ? "no time" : istTime(event.startsAt), event.venueName, event.source]
                          .filter(Boolean)
                          .join(", ")}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {post.events.length > 0 && (
              <p>
                Added:{" "}
                {post.events.map((event, index) => (
                  <span key={event.id}>
                    {index > 0 && ", "}
                    <NewTab href={eventPath(event.id)}>{`${event.title}, ${istTime(event.startsAt)}`}</NewTab>
                  </span>
                ))}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {open.length === 0 ? dialog(null, false) : open.map((date) => dialog(date, open.length > 1))}
              <Button size="sm" variant="outline" aria-disabled={busy} onClick={() => act(post.events.length > 0 ? "done" : "reject")}>
                {post.events.length > 0 ? "Done with this post" : "Reject"}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </li>
  );
}

/** Hosts' posts a person reads before anything of them is public. */
export function ReviewQueuePage() {
  const { data, error, loading, reload } = useApi<PostsResponse>("/api/posts");
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const linkField = useRef<HTMLInputElement>(null);
  /** Where the person was when a post moved on: the next card takes the focus once the new list is here. */
  const left = useRef<{ id: string; index: number; from: PostsResponse } | null>(null);

  useEffect(() => {
    const at = left.current;
    if (at === null || data === undefined || data === at.from) return;
    left.current = null;
    const next = data.waiting.find((post) => post.id === at.id) ?? data.waiting[Math.min(at.index, data.waiting.length - 1)];
    const card = [...(list.current?.children ?? [])].find((item) => item instanceof HTMLElement && item.dataset.post === next?.id);
    if (!card) return linkField.current?.focus();
    card.scrollIntoView({ block: "start" });
    card.querySelector("button")?.focus({ preventScroll: true });
  }, [data]);

  /** Reads the list again. The focus goes to this post if it waits, or else to the one that took its place. */
  const leave = (id: string) => {
    if (data)
      left.current = {
        id,
        index: Math.max(
          0,
          data.waiting.findIndex((post) => post.id === id),
        ),
        from: data,
      };
    reload();
  };

  /** Sends one change. The buttons are never `disabled`, which would drop the focus. `id` is the post it decides on. */
  const act = async (path: string, body?: unknown, id?: string): Promise<boolean> => {
    if (busy) return false;
    setFailure(undefined);
    setBusy(true);
    try {
      await request(path, { method: "POST", body });
      if (id !== undefined) leave(id);
      return true;
    } catch (caught) {
      setFailure(caught instanceof Error ? caught.message : String(caught));
      // Someone else decided on it, so what is on the page is old.
      if (id !== undefined && caught instanceof ApiError && caught.status === 409) leave(id);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<Decided>[] = [
    { header: "Decided (IST)", cell: (post) => istTime(post.decidedAt), className: "whitespace-nowrap" },
    { header: "Host", cell: (post) => post.host, className: "max-w-40 truncate" },
    { header: "Post", cell: (post) => <NewTab href={post.url}>{post.title ?? "Open the post"}</NewTab>, className: "max-w-64 truncate" },
    { header: "State", cell: (post) => <Badge variant={post.state === "approved" ? "secondary" : "outline"}>{post.state}</Badge> },
    {
      header: "Events",
      className: "max-w-64 truncate",
      cell: (post) =>
        post.state === "rejected" ? (
          <Button
            size="sm"
            variant="outline"
            aria-disabled={busy}
            onClick={() => void act(`/api/posts/${post.id}/reopen`, undefined, post.id)}
          >
            Put back
          </Button>
        ) : (
          post.events.map((event) => (
            <div key={event.id} className="truncate">
              <NewTab href={eventPath(event.id)}>{`${event.title}, ${istTime(event.startsAt)}`}</NewTab>
            </div>
          ))
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="To review"
        description="Hosts' posts, soonest date first. We read the facts out of the caption, and you check them. Nothing is public until you add it."
      />
      {error && <ErrorAlert error={error} />}
      {failure && (
        // In view wherever the person is in a long list.
        <div className="fixed inset-x-4 bottom-0 z-40 mx-auto max-w-xl">
          <ErrorAlert error={failure} title="Not done" />
        </div>
      )}
      <PasteForm linkField={linkField} busy={busy} add={(body) => act("/api/posts", body)} added={reload} />
      {data && data.waiting.length === 0 && <p className="mb-6 text-muted-foreground text-sm">Nothing waits. Paste a post above.</p>}
      <ul ref={list} className="mb-8 space-y-4" aria-label="Waiting posts">
        {data?.waiting.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            busy={busy}
            moved={() => {
              setFailure(undefined);
              leave(post.id);
            }}
            act={(verb) => void act(`/api/posts/${post.id}/${verb}`, undefined, post.id)}
          />
        ))}
      </ul>
      <h2 className="mb-2 font-semibold">Decided</h2>
      <DataTable columns={columns} rows={data?.decided} loading={loading} rowKey={(post) => post.id} empty="No post decided yet." />
    </>
  );
}

function PasteForm({
  linkField,
  busy,
  add,
  added,
}: {
  linkField: React.RefObject<HTMLInputElement | null>;
  busy: boolean;
  add: (body: unknown) => Promise<boolean>;
  added: () => void;
}) {
  const today = istCalendarDate(new Date());
  const [url, setUrl] = useState("");
  const [host, setHost] = useState("");
  const [postedOn, setPostedOn] = useState(today);
  const [caption, setCaption] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!(await add({ url, host, postedOn, caption }))) return;
    // The next post is often another host's, from another day, and neither can be corrected later.
    setUrl("");
    setHost("");
    setPostedOn(today);
    setCaption("");
    linkField.current?.focus();
    added();
  };

  return (
    <form className="mb-6 grid gap-2 sm:grid-cols-[2fr_1fr_auto]" onSubmit={(event) => void submit(event)}>
      <label className="grid gap-1 text-xs">
        Link to the post
        <Input
          ref={linkField}
          required
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://www.instagram.com/p/..."
        />
      </label>
      <label className="grid gap-1 text-xs">
        Host's Instagram name
        <Input required maxLength={120} value={host} onChange={(e) => setHost(e.target.value)} />
      </label>
      <label className="grid gap-1 text-xs">
        Posted on
        <Input required type="date" max={today} value={postedOn} onChange={(e) => setPostedOn(e.target.value)} />
      </label>
      <label className="grid gap-1 text-xs sm:col-span-3">
        Caption, as it is
        <textarea
          className="min-h-20 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm"
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
        />
      </label>
      <Button type="submit" size="sm" className="justify-self-start" aria-disabled={busy}>
        Read the post
      </Button>
    </form>
  );
}

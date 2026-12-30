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
import type {
  AccountsResponse,
  AddAccountsResponse,
  AdHostsResponse,
  FollowAdHostResponse,
  PostsResponse,
  ReadAccountResponse,
  WaitingPost,
} from "../types";

type Decided = PostsResponse["decided"][number];
type PostDate = WaitingPost["dates"][number];

const TEXTAREA = "w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm";
const messageOf = (caught: unknown) => (caught instanceof Error ? caught.message : String(caught));

const openIt = (post: { isAd: boolean }) => (post.isAd ? "Open the ad" : "Open the post");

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
function PostCard({
  post,
  busy,
  moved,
  act,
}: {
  post: WaitingPost;
  busy: boolean;
  moved: (answer: unknown) => void;
  act: (verb: string) => void;
}) {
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
        find_us: post.sent?.findUs,
      }}
      post={{
        id: post.id,
        trigger: date !== null && open.length > 1 ? `Check and add ${when(date)}` : "Check and add",
        day: date !== null && date.startsAt === null ? date.day : null,
        more,
        aside: (
          <section
            aria-label={post.isAd ? "The ad" : "The post"}
            className="max-h-56 space-y-2 overflow-y-auto rounded-md border bg-muted/50 p-3 md:max-h-[60vh]"
          >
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
              {post.sent && <Badge variant="secondary">Sent from the website</Badge>}
              <span className="font-normal text-muted-foreground text-xs">
                {post.isAd ? "ad since" : "posted"} {dayName(istCalendarDate(new Date(post.postedAt)))}
              </span>
              <span className="font-normal text-xs">
                <NewTab href={post.url}>{openIt(post)}</NewTab>
              </span>
            </h2>
            {post.sent && (
              <p className="text-muted-foreground text-sm">
                Anyone can send this. Open the link and check that the words and the host match.
              </p>
            )}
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
              {post.sent?.comesAlone && <Fact label="Coming alone">{post.sent.comesAlone}</Fact>}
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
  const accounts = useApi<AccountsResponse>("/api/instagram-accounts");
  const adHosts = useApi<AdHostsResponse>("/api/ad-hosts");
  const [failure, setFailure] = useState<string>();
  const [note, setNote] = useState<string>();
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const linkField = useRef<HTMLInputElement>(null);
  /** Where the person was when a post moved on: the next card takes the focus once the new list is here. */
  const left = useRef<{ id: string; index: number; from: PostsResponse } | null>(null);

  useEffect(() => {
    const at = left.current;
    if (at === null || data === undefined || data === at.from) return;
    left.current = null;
    // Posts above it can have left with it, so its place in the list says nothing.
    const waits = new Set(data.waiting.map((post) => post.id));
    const next =
      data.waiting.find((post) => post.id === at.id) ??
      at.from.waiting.slice(at.index).find((post) => waits.has(post.id)) ??
      data.waiting.at(-1);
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

  /** What a decision brought besides its own post: the others of the host that it settled. */
  const tell = (answer: unknown, host: string | undefined) => {
    const { rejected = 0 } = (answer ?? {}) as { rejected?: number };
    setNote(
      rejected > 0
        ? `${plural(rejected, "other post")} of ${host} named the same place and day as this event and no other start, so we rejected ${rejected === 1 ? "it" : "them"}. You can put any back under Decided.`
        : undefined,
    );
  };

  /** Sends one change. The buttons are never `disabled`, which would drop the focus. `id` is the post it decides on. */
  const act = async (path: string, body?: unknown, id?: string): Promise<boolean> => {
    if (busy) return false;
    setFailure(undefined);
    setBusy(true);
    try {
      const answer = await request(path, { method: "POST", body });
      tell(answer, data?.waiting.find((post) => post.id === id)?.host);
      if (id !== undefined) leave(id);
      return true;
    } catch (caught) {
      setFailure(messageOf(caught));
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
    { header: "Post", cell: (post) => <NewTab href={post.url}>{post.title ?? openIt(post)}</NewTab>, className: "max-w-64 truncate" },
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
        description="Hosts' posts and ads, soonest date first. We read the facts out of the caption, and you check them. Nothing is public until you add it."
      />
      {error && <ErrorAlert error={error} />}
      {failure && (
        // In view wherever the person is in a long list.
        <div className="fixed inset-x-4 bottom-0 z-40 mx-auto max-w-xl">
          <ErrorAlert error={failure} title="Not done" />
        </div>
      )}
      <div
        role="status"
        className="fixed inset-x-4 bottom-4 z-40 mx-auto max-w-xl rounded-md border bg-background p-3 text-sm shadow-md empty:hidden"
      >
        {note && (
          <div className="flex items-start gap-3">
            <p className="min-w-0 flex-1 break-words">{note}</p>
            <Button size="sm" variant="outline" onClick={() => setNote(undefined)}>
              Close
            </Button>
          </div>
        )}
      </div>
      <PasteForm linkField={linkField} busy={busy} add={(body) => act("/api/posts", body)} added={reload} />
      <Accounts
        accounts={accounts}
        found={reload}
        // An advertiser we read, or read no longer, leaves the other list or comes back to it.
        changed={adHosts.reload}
      />
      <AdHosts adHosts={adHosts} found={reload} changed={accounts.reload} />
      {data && data.waiting.length === 0 && <p className="mb-6 text-muted-foreground text-sm">Nothing waits. Paste a post above.</p>}
      <ul ref={list} className="mb-8 space-y-4" aria-label="Waiting posts">
        {data?.waiting.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            busy={busy}
            moved={(answer) => {
              setFailure(undefined);
              tell(answer, post.host);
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

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

type Read = Extract<ReadAccountResponse, { ok: true }>;

/** What reading one or more accounts brought. */
const foundIn = (sum: Omit<Read, "ok">, accounts: number) =>
  [
    `${plural(sum.queued, "new post")} to review from ${plural(accounts, "account")}.`,
    sum.known > 0 && `${sum.known} here already.`,
    sum.repeats > 0 && `${plural(sum.repeats, "repeat")} left out.`,
    sum.skipped > 0 && `${sum.skipped} with no day to come left out.`,
    sum.unreadable > 0 && `${sum.unreadable} could not be read.`,
  ]
    .filter(Boolean)
    .join(" ");

const readAccount = (name: string) =>
  request<ReadAccountResponse>(`/api/instagram-accounts/${encodeURIComponent(name)}/read`, { method: "POST" });

/** The hosts' accounts we read once a day. Closed until asked for, so the waiting posts stay near the top. */
function Accounts({
  accounts: { data, error, reload },
  found,
  changed,
}: {
  accounts: ReturnType<typeof useApi<AccountsResponse>>;
  found: () => void;
  changed: () => void;
}) {
  const [names, setNames] = useState("");
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const [failure, setFailure] = useState<string>();
  const field = useRef<HTMLTextAreaElement>(null);
  const failing = data?.accounts.filter((account) => account.lastFailure !== null).length ?? 0;

  /** One step at a time: reading costs money, so a second click while it runs does nothing. */
  const run = async (step: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setFailure(undefined);
    setNotes([]);
    try {
      await step();
    } catch (caught) {
      setFailure(messageOf(caught));
    } finally {
      setBusy(false);
      reload();
      changed();
    }
  };

  /** One request per account, so each answer shows at once and none runs long. `before` stays above what the reads say. */
  const read = async (list: string[], before: string[] = []) => {
    const sum = { read: 0, queued: 0, known: 0, repeats: 0, skipped: 0, unreadable: 0 };
    const say = (last: string) => setNotes([...before, last]);
    const told = () => foundIn(sum, sum.read);
    try {
      for (const [index, name] of list.entries()) {
        say(`Reading ${name}, ${index + 1} of ${list.length}. ${index > 0 ? told() : ""}`);
        const result = await readAccount(name);
        reload();
        if (!result.ok) {
          before = [...before, `${name}: ${result.failure}`];
          continue;
        }
        sum.read += 1;
        for (const key of ["queued", "known", "repeats", "skipped", "unreadable"] as const) sum[key] += result[key];
        if (result.queued > 0) found();
      }
    } finally {
      setNotes(sum.read > 0 ? [...before, told()] : before);
    }
  };

  const add = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const { added, known, bad, unread } = await request<AddAccountsResponse>("/api/instagram-accounts", {
        method: "POST",
        body: { names },
      });
      // What was not taken stays in the field, to be corrected.
      setNames(bad.join("\n"));
      reload();
      await read(unread, [
        ...(added.length > 0 ? [`Added ${added.join(", ")}.`] : []),
        ...(known.length > 0 ? [`On the list already: ${known.join(", ")}.`] : []),
        ...(bad.length > 0 ? [`Not an account name or a profile link: ${bad.join(", ")}.`] : []),
      ]);
    });
  };

  return (
    <details className="mb-6 text-sm">
      <summary className="cursor-pointer text-muted-foreground">
        Instagram accounts we read{data && `: ${data.accounts.length}`}
        {failing > 0 && <span className="text-destructive">, {failing} could not be read</span>}
        {data !== undefined && data.stale > 0 && <span className="text-destructive">, {data.stale} not read for 2 days</span>}
      </summary>
      <div className="mt-3 grid gap-3">
        <form className="grid gap-2" onSubmit={add}>
          <label className="grid gap-1 text-xs">
            Instagram names or profile links, one or many
            <textarea
              ref={field}
              required
              className={`min-h-16 ${TEXTAREA}`}
              aria-describedby="accounts-hint"
              autoCapitalize="none"
              spellCheck={false}
              value={names}
              onChange={(e) => setNames(e.target.value)}
            />
          </label>
          <p id="accounts-hint" className="text-muted-foreground text-xs">
            Check first that the account is in Hyderabad. Three of the first eleven names we were given were not. We read each one now, then
            once a day.
          </p>
          <Button type="submit" size="sm" className="justify-self-start" aria-disabled={busy}>
            Add and read
          </Button>
        </form>
        <div role="status" className="space-y-0.5 break-words empty:hidden">
          {notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
        {(failure || error) && <ErrorAlert error={failure ?? error!} title="Not done" />}
        {data && data.accounts.length > 0 && (
          <ul aria-label="Accounts" className="max-h-80 divide-y overflow-y-auto rounded-md border">
            {data.accounts.map(({ name, lastReadAt, lastFailure }) => (
              <li key={name} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <div className="min-w-0 flex-1 basis-60 break-words">
                  <NewTab href={`https://www.instagram.com/${name}/`}>{name}</NewTab>{" "}
                  <span className="text-muted-foreground text-xs">
                    {lastReadAt === null ? "not read yet" : `read ${istTime(lastReadAt)}`}
                  </span>
                  {lastFailure !== null && <p className="text-destructive text-xs">{lastFailure}</p>}
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Read ${name} now`}
                    aria-disabled={busy}
                    onClick={() => void run(() => read([name]))}
                  >
                    Read now
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Remove ${name}`}
                    aria-disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await request(`/api/instagram-accounts/${encodeURIComponent(name)}`, { method: "DELETE" });
                        setNotes([`Removed ${name}. Its posts stay.`]);
                        // The button goes with its row.
                        field.current?.focus();
                      })
                    }
                  >
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}

type AdHost = AdHostsResponse["hosts"][number];

/**
 * The advertisers found in ads, for a person to follow or to leave. About a hundred after the first search, so each decision takes the
 * row away and the focus goes to the same button of the next one. Reading a followed account goes on behind it.
 */
function AdHosts({
  adHosts: { data, error, reload },
  found,
  changed,
}: {
  adHosts: ReturnType<typeof useApi<AdHostsResponse>>;
  found: () => void;
  changed: () => void;
}) {
  const [decided, setDecided] = useState<ReadonlySet<string>>(new Set());
  /** The last decision, told where its row was. */
  const [last, setLast] = useState<{ host: AdHost; index: number; canUndo: boolean; text: string }>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const list = useRef<HTMLUListElement>(null);
  const summary = useRef<HTMLElement>(null);
  const next = useRef<{ index?: number; pageId?: string; button: "follow" | "reject" } | null>(null);
  /** One read at a time, in the order they were asked for. */
  const reads = useRef(Promise.resolve());
  const hosts = data?.hosts.filter((host) => !decided.has(host.pageId)) ?? [];
  const failed = data?.failed ?? [];

  // Once an answer comes without them the server decides, so a host whose account is removed is here again.
  useEffect(() => {
    setDecided((held) => new Set(data?.hosts.flatMap(({ pageId }) => (held.has(pageId) ? [pageId] : []))));
  }, [data]);

  useEffect(() => {
    const to = next.current;
    if (to === null) return;
    const rows = [...(list.current?.querySelectorAll<HTMLElement>("[data-host]") ?? [])];
    const row = to.pageId === undefined ? rows[Math.min(to.index ?? 0, rows.length - 1)] : rows.find((r) => r.dataset.host === to.pageId);
    // A row that was put back comes with the next answer.
    if (row === undefined && to.pageId !== undefined) return;
    next.current = null;
    (row?.querySelector<HTMLElement>(`[data-button=${to.button}]`) ?? summary.current)?.focus();
  }, [decided, data]);

  const run = async (step: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setFailure(undefined);
    try {
      await step();
    } catch (caught) {
      setFailure(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  const leave = (host: AdHost, button: "follow" | "reject", text: string) => {
    const index = hosts.indexOf(host);
    next.current = { index, button };
    setLast({ host, index, canUndo: button === "reject", text });
    setDecided(new Set(decided).add(host.pageId));
  };

  const reject = (host: AdHost) =>
    run(async () => {
      await request(`/api/ad-hosts/${host.pageId}/reject`, { method: "POST" });
      leave(host, "reject", `${host.name}: not for us.`);
      reload();
      // Its waiting ads go with it, and come back with it.
      found();
    });

  const undo = ({ pageId }: AdHost) =>
    run(async () => {
      await request(`/api/ad-hosts/${pageId}/restore`, { method: "POST" });
      next.current = { pageId, button: "reject" };
      setLast(undefined);
      setDecided(new Set([...decided].filter((id) => id !== pageId)));
      reload();
      found();
    });

  const follow = (host: AdHost, typed: string) =>
    run(async () => {
      const { name } = await request<FollowAdHostResponse>(`/api/ad-hosts/${host.pageId}/follow`, {
        method: "POST",
        body: { instagram: typed },
      });
      const say = (text: string) => setLast((held) => (held?.host.pageId === host.pageId ? { ...held, text: `${name}: ${text}` } : held));
      leave(host, "follow", `${name}: we follow it now. Reading its posts.`);
      reload();
      changed();
      reads.current = reads.current.then(async () => {
        try {
          const result = await readAccount(name);
          say(result.ok ? foundIn(result, 1) : result.failure);
          if (result.ok && result.queued > 0) found();
        } catch (caught) {
          say(`on the list, and not read yet. ${messageOf(caught)}`);
        }
        changed();
      });
    });

  const told = last && (
    <li key="told" className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-muted/50 px-3 py-2">
      <span className="min-w-0 break-words">{last.text}</span>
      {last.canUndo && (
        <Button size="sm" variant="outline" className="max-sm:h-10" aria-disabled={busy} onClick={() => void undo(last.host)}>
          Undo
        </Button>
      )}
    </li>
  );

  return (
    <details className="mb-6 text-sm">
      <summary ref={summary} className="cursor-pointer text-muted-foreground">
        Hosts found in ads{data && `: ${hosts.length}`}
        {failed.length > 0 && <span className="text-destructive">, {plural(failed.length, "search", "searches")} did not work</span>}
      </summary>
      <div className="mt-3 grid gap-3">
        <p className="text-muted-foreground text-xs">
          Who runs ads that name Hyderabad. We search once a week, and an ad with a day to come waits below by itself. Look at the profile
          before you follow it.
        </p>
        {[...new Set(failed.map((search) => search.failure))].map((reason) => (
          <p key={reason} className="text-destructive text-xs">
            {reason}
          </p>
        ))}
        <p role="status" className="sr-only">
          {last?.text}
        </p>
        {(failure || error) && <ErrorAlert error={failure ?? error!} title="Not done" />}
        {data && hosts.length === 0 && !last && <p className="text-muted-foreground">Nobody waits here.</p>}
        <ul
          ref={list}
          aria-label="Hosts found in ads"
          className="divide-y rounded-md border empty:hidden"
          // A key held down would decide on one row after another.
          onKeyDown={(event) => event.repeat && event.key === "Enter" && event.preventDefault()}
        >
          {hosts.flatMap((host, index) => [
            last?.index === index && told,
            <AdHostRow
              key={host.pageId}
              host={host}
              busy={busy}
              follow={(typed) => void follow(host, typed)}
              reject={() => void reject(host)}
            />,
          ])}
          {last !== undefined && last.index >= hosts.length && told}
        </ul>
      </div>
    </details>
  );
}

function AdHostRow({ host, busy, follow, reject }: { host: AdHost; busy: boolean; follow: (typed: string) => void; reject: () => void }) {
  const { name, instagram } = host;
  const [typed, setTyped] = useState(instagram ?? "");
  return (
    <li data-host={host.pageId} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
      <div className="min-w-0 flex-1 basis-72 space-y-0.5">
        <p className="flex flex-wrap gap-x-2 break-words font-medium">
          {name !== instagram && name}
          {instagram !== null && (
            <span className="font-normal">
              <NewTab href={`https://www.instagram.com/${instagram}/`}>{instagram}</NewTab>
            </span>
          )}
          <span className="font-normal">
            <NewTab href={host.adUrl}>Open the ad</NewTab>
          </span>
        </p>
        <p className="line-clamp-2 break-words text-muted-foreground text-xs">{host.words || "The ad has no words."}</p>
      </div>
      <div className="flex flex-wrap gap-2 max-sm:w-full">
        <form
          // Its field and button stand in one row with "Not for us", and on a phone the field has a line of its own.
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            follow(typed);
          }}
        >
          {/* Also when the ad gave a name, because it can be wrong. */}
          <Input
            required
            data-button={instagram === null ? "follow" : undefined}
            className="h-7 w-44 max-sm:h-10 max-sm:w-full"
            aria-label={`Instagram name of ${name}`}
            placeholder="Instagram name"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={300}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            data-button={instagram === null ? undefined : "follow"}
            className="max-sm:h-10 max-sm:flex-1"
            aria-label={`Follow on Instagram: ${name}`}
            aria-disabled={busy}
          >
            Follow on Instagram
          </Button>
        </form>
        <Button
          size="sm"
          variant="outline"
          data-button="reject"
          className="max-sm:h-10"
          aria-label={`Not for us: ${name}`}
          aria-disabled={busy}
          onClick={reject}
        >
          Not for us
        </Button>
      </div>
    </li>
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
        <textarea className={`min-h-20 ${TEXTAREA}`} value={caption} onChange={(e) => setCaption(e.target.value)} />
      </label>
      <Button type="submit" size="sm" className="justify-self-start" aria-disabled={busy}>
        Read the post
      </Button>
    </form>
  );
}

import { HOST_POST_LIMITS, HOST_POST_PATH, type HostPostField, type HostPostRead, type HostPostView } from "@turnout/contract/hostPost";
import type { ReactNode } from "react";
import { rupees } from "../../catalog/price.js";
import { formatIst, formatIstDate, startOfDayIst } from "../../utils/time.js";
import type { EventCard } from "../types.js";
import { Header } from "./Header.js";
import { Card } from "./Listing.js";

type FormView = Extract<HostPostView, { page: "form" }>;
type PrivateView = Extract<HostPostView, { page: "private" }>;

interface FieldProps {
  name: HostPostField;
  label: string;
  hint?: string;
  view: FormView;
  required?: boolean;
  /** Lines of a text area. Left out, it is one line. */
  rows?: number;
  type?: "url";
}

/** A label, its hint, the message when something is wrong with it, and the input. */
function Field({ name, label, hint, view, required = false, rows, type }: FieldProps) {
  const error = view.errors[name];
  const about = [hint && `${name}-hint`, error && `${name}-error`].filter(Boolean).join(" ");
  const control = {
    id: name,
    name,
    required,
    defaultValue: view.values[name],
    "aria-describedby": about || undefined,
    "aria-invalid": error ? true : undefined,
  };
  return (
    <div className="field">
      <label htmlFor={name}>
        {label}
        {required ? null : <span className="meta"> (optional)</span>}
      </label>
      {hint ? (
        <p className="meta" id={`${name}-hint`}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className="fault" id={`${name}-error`}>
          {error}
        </p>
      ) : null}
      {rows ? <textarea {...control} rows={rows} /> : <input {...control} type={type ?? "text"} />}
    </div>
  );
}

const joined = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

/** What we read, as the event will look in the list: the one moment of this page. What is missing is said under it. */
function ReadCard({ read }: { read: HostPostRead }) {
  const { title, dates, place, price } = read;
  const missing = [
    title === null && "the name",
    dates.length === 0 && "the day",
    // A time is read only beside a day, so with no day we cannot say that it is missing.
    dates.some((date) => date.startsAt === null && !date.isOver) && "the time",
    place === null && "the place",
    price === null && "the price",
  ].filter((fact) => fact !== false);
  const one = dates.length === 1 ? dates[0] : undefined;
  const when = ({ day, startsAt }: (typeof dates)[number]) => (startsAt === null ? formatIstDate(startOfDayIst(day)) : formatIst(startsAt));
  const over = ({ needsYear }: (typeof dates)[number]) =>
    needsYear ? "That day is over. If you mean one still to come, add the year." : "That day is over.";
  const facts: [string, ReactNode][] = [];
  if (one) facts.push(["m-date", when(one)]);
  if (place !== null) facts.push(["", place]);
  if (price !== null) facts.push(["m-price", rupees(price)]);
  return (
    <article className="card read">
      {title === null ? null : <h3>{title}</h3>}
      {dates.length > 1 ? (
        <ul className="meta">
          {dates.map((date) => (
            <li key={date.day}>
              <span className="m-date">{when(date)}</span>
              {date.isOver ? ` · ${over(date)}` : null}
            </li>
          ))}
        </ul>
      ) : null}
      {facts.length > 0 ? (
        <p className="meta">
          {facts.map(([className, fact], index) => (
            <span key={className}>
              {index > 0 ? " · " : null}
              <span className={className || undefined}>{fact}</span>
            </span>
          ))}
        </p>
      ) : null}
      {one?.isOver ? <p className="note">{over(one)}</p> : null}
      {missing.length > 0 ? (
        <p className="note">
          {`We could not find ${joined(missing)}. Add ${missing.length > 1 ? "them" : "it"} to your words.`}
          {dates.length === 0 ? " Write the day as a date, like 17 October." : null}
        </p>
      ) : null}
      {read.countsFromToday ? <p className="note">Check the day. We count from today.</p> : null}
      {read.hasIndianScript && missing.length > 0 ? (
        <p className="note">Our reader knows English only. Add one line in English, or just send it.</p>
      ) : null}
    </article>
  );
}

const WhatWeList = () => (
  <section aria-labelledby="what-we-list">
    <h2 id="what-we-list" className="section-heading">
      What we list
    </h2>
    <p className="description">
      Events in Hyderabad that anyone can come to: board games, runs, workshops, open mics, meetups. Not private parties, offers, job drives
      or online-only events.
    </p>
  </section>
);

/** The fault at the top of the page, which takes the focus so that nobody has to look for it. */
function Summary({ view, email }: { view: FormView; email: string }) {
  const faults = Object.entries(view.errors);
  if (view.problem === null && faults.length === 0) return null;
  return (
    // biome-ignore lint/a11y/noAutofocus: the page was drawn again because of this, and there is no script to move the focus
    <div className="card summary" role="alert" tabIndex={-1} autoFocus>
      {view.problem === null ? <p>Not sent yet. Please look at this:</p> : <p>{view.problem}</p>}
      {view.isFull ? (
        <p>
          <a className="link" href={`mailto:${email}`}>
            {email}
          </a>
        </p>
      ) : null}
      {faults.length > 0 ? (
        <ul>
          {faults.map(([name, message]) => (
            <li key={name}>
              <a href={`#${name}`}>{message}</a>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** /list-your-event: a host pastes a post, sees what we read in it, and sends it. One form and no script. */
export function ListYourEvent({ view, email }: { view: FormView; email: string }) {
  const { read, values, errors } = view;
  const hasFault = view.problem !== null || Object.keys(errors).length > 0;
  return (
    <>
      <Header />
      <h1>List your event</h1>
      <p className="description">
        Running something in Hyderabad that people can come to on their own? Paste your post and we'll read the details. It's free, and you
        need no account.
      </p>
      <Summary view={view} email={email} />
      <form className="ask" action={HOST_POST_PATH} method="post">
        {view.code === null ? null : <input type="hidden" name="code" value={view.code} />}
        {read === null ? null : <input type="hidden" name="read_on" value={read.readOn} />}
        {read === null ? null : (
          <section className="answer" aria-labelledby="read-heading">
            {/* biome-ignore lint/a11y/noAutofocus: this is what they asked for, and there is no script to move the focus */}
            <h2 id="read-heading" className="section-heading" tabIndex={-1} autoFocus={!hasFault}>
              Here's what we read
            </h2>
            <ReadCard read={read} />
            <div className="field">
              {errors.runs_it ? (
                <p className="fault" id="runs_it-error">
                  {errors.runs_it}
                </p>
              ) : null}
              <label className="check">
                <input
                  id="runs_it"
                  name="runs_it"
                  type="checkbox"
                  value="yes"
                  required
                  defaultChecked={values.runs_it}
                  aria-describedby={errors.runs_it ? "runs_it-error" : undefined}
                  aria-invalid={errors.runs_it ? true : undefined}
                />
                I run this event, or the host asked me to send it.
              </label>
            </div>
            <p className="actions">
              {/* First in the page, so Enter reads and never sends. It needs no tick. */}
              <button type="submit" className="button secondary" name="do" value="read" formNoValidate>
                Read again
              </button>
              <button type="submit" className="button primary" name="do" value="send">
                Send for review
              </button>
            </p>
            <p className="meta">Not right? Change your words below and read again.</p>
          </section>
        )}
        <Field
          view={view}
          name="words"
          label="The words of your post"
          hint="The name, the day, the time, the place and the price. Put the name on the first line."
          required
          rows={8}
        />
        <Field
          view={view}
          name="link"
          label="Link to the post or booking page"
          hint="We open this to check the details, and to reach you if we have a question."
          required
          type="url"
        />
        <Field view={view} name="host" label="Host's name or Instagram name" required />
        <Field
          view={view}
          name="find_us"
          label="How do people find you when they arrive?"
          hint="The long table by the yellow lamp. No phone numbers, please."
        />
        <Field
          view={view}
          name="comes_alone"
          label="What happens when someone comes alone?"
          hint="Who says hello, and do they get a partner or a table?"
          rows={3}
        />
        <div className="trap">
          <label htmlFor="company_url">Leave this empty</label>
          <input id="company_url" name="company_url" type="text" tabIndex={-1} autoComplete="off" />
        </div>
        <p className="actions">
          <button
            type="submit"
            className={read === null ? "button primary" : "button secondary"}
            name="do"
            value="read"
            formNoValidate={read !== null}
          >
            {read === null ? "Read my post" : "Read again"}
          </button>
        </p>
        <p className="meta">
          Nothing is public yet. <a href="/privacy">Privacy notice</a>
        </p>
      </form>
      <WhatWeList />
    </>
  );
}

const SENT_LABELS: Record<HostPostField, string> = {
  words: "Your words",
  link: "Link",
  host: "Host",
  find_us: "Finding you",
  comes_alone: "Coming alone",
};

const SendNext = () => (
  <p className="actions">
    <a className="button primary" href={HOST_POST_PATH}>
      Send your next date
    </a>
  </p>
);

/** /list-your-event/<code>: what became of a post a host sent. Anyone with the address can open it. */
export function SentEvent({ view, events, address, email }: { view: PrivateView; events: EventCard[]; address: string; email: string }) {
  if (events.length > 0)
    return (
      <>
        <Header />
        <h1>{events.length === 1 ? "Your event is listed" : "Your events are listed"}</h1>
        <p className="lede">Open it to share its link.</p>
        <div className="listing">
          {events.map((row) => (
            <Card key={row.id} row={row} moreDates={0} />
          ))}
        </div>
        <SendNext />
      </>
    );
  if (view.state === "approved")
    return (
      <>
        <Header />
        <h1>This event isn't listed now</h1>
        <p>It may be over, or it was taken down.</p>
        <SendNext />
      </>
    );
  if (view.state === "rejected")
    return (
      <>
        <Header />
        <h1>We didn't add this one</h1>
        <p className="description">It may be listed already from another post, or it isn't something we list.</p>
        <WhatWeList />
        <p>
          Something to ask?{" "}
          <a className="link" href={`mailto:${email}`}>
            {email}
          </a>
        </p>
      </>
    );
  const sent = (Object.keys(HOST_POST_LIMITS) as HostPostField[]).filter((name) => view.sent[name] !== "");
  return (
    <>
      <Header />
      <h1>We've got it</h1>
      <p className="description">A person will read it. Keep this page's address: it tells you what happened.</p>
      <p className="address">
        <a href={address}>{address}</a>
      </p>
      <h2 className="section-heading">What you sent</h2>
      <dl className="sent">
        {sent.map((name) => (
          <div key={name}>
            <dt>{SENT_LABELS[name]}</dt>
            <dd className="description">{view.sent[name]}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

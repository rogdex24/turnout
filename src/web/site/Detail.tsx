import type { PublicReview, ReviewRollup } from "@turnout/contract/app/reviews";
import { GETTING_HOME_TITLE, type GettingHome, METRO_TIMINGS_LINK } from "@turnout/contract/gettingHome";
import { HOST_APP_NAMES, hostApp } from "@turnout/contract/hostLink";
import { LAST_TRAIN } from "@turnout/contract/metro";
import { ticketPrices } from "@turnout/contract/price";
import { CalendarPlus, ChevronDown, ExternalLink, Map as MapIcon } from "lucide-react";
import type { ReactNode } from "react";
import { areaLabel } from "../../catalog/area.js";
import { MANUAL_SOURCE } from "../../catalog/listability.js";
import { priceWords, readTickets, rupees } from "../../catalog/price.js";
import { formatIst, formatIstDate } from "../../utils/time.js";
import { photoUrl } from "../api.js";
import { SITE_NAME } from "../config.js";
import { CategoryTag } from "../map/components/CategoryIcon.js";
import { LAYOUT } from "../map/layout.js";
import { siteName } from "../map/model/format.js";
import { linkName, type MoreEvents } from "../queries.js";
import { publicSourceUrl } from "../source-url.js";
import type { EventCard, NewcomerDetails } from "../types.js";
import { AllEvents, Header } from "./Header.js";
import { hasNewcomerFacts, NewcomerFacts } from "./Host.js";
import { EventRow } from "./Listing.js";
import { rollupLine, shortRollup } from "./rating.js";

const Glyph = ({ as: Icon }: { as: typeof MapIcon }) => (
  <Icon className="i" size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" />
);

/** The day and time an event page prints, and the day alone when the source gave no time. */
export const whenWords = (row: EventCard): string => (row.timeKind === "date-only" ? formatIstDate(row.startsAt) : formatIst(row.startsAt));

/** What decides whether somebody goes: that it is off or over, then the day, the place and the price, in that order. */
function Essentials({ row, status, children }: { row: EventCard; status?: string | null; children?: ReactNode }) {
  const area = row.area === "other" ? null : areaLabel(row.area);
  const venue = row.venueName ?? "Venue not listed";
  return (
    <div className="essentials">
      {status ? <p>{status}</p> : null}
      <p>{whenWords(row)}</p>
      <p>
        {venue}
        {area && !venue.includes(area) ? `, ${area}` : null}
      </p>
      {row.address ? <p className="meta">{row.address}</p> : null}
      {children}
    </div>
  );
}

/** The source's picture, with the credit the app gives it. One that fails leaves the quiet ground. */
function Cover({ src, credit }: { src: string; credit: string | null }) {
  return (
    <figure className="cover">
      <div>
        <img src={src} alt="" fetchPriority="high" decoding="async" referrerPolicy="no-referrer" />
      </div>
      {credit ? <figcaption className="meta">{credit}</figcaption> : null}
    </figure>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="section-heading">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** The station, then the trains and the end behind one line. A ride that is needed is never behind it. */
function Home({ station, lines }: GettingHome) {
  const folded = station && lines.length > 1 ? lines.filter(({ about }) => about !== "ride") : [];
  const text = (some: GettingHome["lines"]) => some.map((line) => <p key={line.about}>{line.text}</p>);
  const timings =
    station || lines.some(({ about }) => about === "train") ? (
      <a className="link" href={LAST_TRAIN.url} rel="noopener noreferrer">
        {METRO_TIMINGS_LINK}
      </a>
    ) : null;
  return (
    <div className="facts">
      {station ? <p>{`${station.title}. ${station.distance}.`}</p> : null}
      {text(lines.filter((line) => !folded.includes(line)))}
      {folded.length > 0 ? (
        <details>
          <summary className="link">
            Last trains and timings
            <Glyph as={ChevronDown} />
          </summary>
          {text(folded)}
          {timings}
        </details>
      ) : (
        timings
      )}
    </div>
  );
}

function More({ from, rows, host }: MoreEvents & { host: string | null }) {
  if (rows.length === 0) return null;
  return (
    <Section id="more" title={from === "host" ? `More from ${host}` : `Also that ${from}`}>
      <div className="day">
        {rows.map((row) => (
          <EventRow key={row.id} row={row} moreDates={0} eager={false} dated={from === "host"} />
        ))}
      </div>
    </Section>
  );
}

/**
 * /e/<id>: the picture, what decides it (day, place, price), the way in, then who hosts it, what to expect, how to get home and what
 * else is on. Only listing-eligible events get one.
 */
export function Detail({
  row,
  host,
  reviews,
  over,
  home,
  more,
  invite,
}: {
  row: EventCard;
  host: NewcomerDetails;
  reviews: DetailReviews;
  /** The date has no year on it and the page stays for good, so a page of an event gone by says so, and offers no way in. */
  over: boolean;
  /** How to get back from an evening event, in the app's own words. */
  home: GettingHome | null;
  more: MoreEvents;
  /** On /i/<id>: the invite above the event. Its button is the page's first one, so the way to the source steps back. */
  invite?: ReactNode;
}) {
  const sourceUrl = publicSourceUrl(row.sourceUrl);
  const chat = hostApp(sourceUrl);
  const site = siteName(linkName(row));
  const photo = photoUrl(row);
  // An event added by hand with no link has no site to name.
  const listing = sourceUrl || row.linkSource !== MANUAL_SOURCE ? `Listing and photo from ${site}` : null;
  const price = priceWords(row);
  const tickets = readTickets(row.tickets);
  const facts = over ? { ...host, findUs: null } : host;
  const go = { href: `/go/${encodeURIComponent(row.publicId)}`, rel: "nofollow noopener noreferrer" };
  const message = chat && `Message the host on ${HOST_APP_NAMES[chat]}`;
  return (
    <>
      <Header />
      {invite ?? <AllEvents />}
      {photo ? <Cover src={photo} credit={chat ? `Details from the host's ${HOST_APP_NAMES[chat]}` : listing} /> : null}
      <h1 className="headline">{row.title}</h1>
      <Essentials row={row} status={over ? "This event is over." : null}>
        <p>
          {price ?? <span className="meta">Price not listed</span>}
          <span className="meta">
            {" · "}
            <CategoryTag category={row.category} size={LAYOUT.categoryIcon.inline} />
          </span>
        </p>
      </Essentials>
      {over ? (
        sourceUrl ? (
          <a className="link" {...go}>
            {message ?? `See where it was listed, on ${site}`}
          </a>
        ) : null
      ) : (
        <div className="actions going">
          {sourceUrl ? (
            <div className={invite ? "way" : "way docks"}>
              <div>
                <a className={`button ${invite ? "secondary" : "primary"} source`} {...go}>
                  <span>{message ?? `Book on ${site}`}</span>
                  <Glyph as={ExternalLink} />
                </a>
              </div>
            </div>
          ) : null}
          <a className="button secondary" href={`/e/${row.publicId}.ics`}>
            <Glyph as={CalendarPlus} />
            Add to calendar
          </a>
          <a className="button secondary" href={`/map?event=${row.publicId}`}>
            <Glyph as={MapIcon} />
            Show on the map
          </a>
        </div>
      )}
      {ticketPrices(tickets)?.list ? (
        <Section id="tickets" title="Tickets">
          <ul className="facts tickets">
            {tickets.map((ticket, at) => (
              // A name can come twice, and the list never changes on the page.
              // biome-ignore lint/suspicious/noArrayIndexKey: server-rendered once, in the source's order
              <li key={at}>
                <span>{ticket.name}</span> <span>{ticket.sold_out ? `${rupees(ticket.price)}, sold out` : rupees(ticket.price)}</span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {host.organiserName || host.repeats || hasNewcomerFacts(facts) ? (
        <Section id="expect" title="What to expect">
          <dl>
            {host.organiserName && host.organiserSlug ? (
              <>
                <dt>Host</dt>
                <dd>
                  <a href={`/o/${host.organiserSlug}`}>{host.organiserName}</a>
                  {shortRollup(reviews.host) ? ` · ${shortRollup(reviews.host)}` : null}
                </dd>
              </>
            ) : null}
            {host.repeats ? (
              <>
                <dt>Repeats</dt>
                <dd>
                  {host.repeats}
                  {shortRollup(reviews.series) ? ` · ${shortRollup(reviews.series)}` : null}
                </dd>
              </>
            ) : null}
            <NewcomerFacts facts={facts} />
          </dl>
        </Section>
      ) : null}
      {home ? (
        <Section id="home" title={GETTING_HOME_TITLE}>
          <Home {...home} />
        </Section>
      ) : null}
      {row.description ? (
        <Section id="about" title="About">
          <p className="description">{row.description}</p>
        </Section>
      ) : null}
      {reviews.rollup.count > 0 ? <Reviews {...reviews} /> : null}
      <More {...more} host={row.organiserName} />
      {invite ? <AllEvents /> : null}
    </>
  );
}

const WayOn = () => (
  <a className="button secondary" href="/">
    See all events
  </a>
);

/** /e/<id> of an event the operator called off: which event it was, and that it is not on. Nothing on it leads to going. */
export function CalledOff({ row }: { row: EventCard }) {
  return (
    <>
      <Header />
      <h1 className="headline">{row.title}</h1>
      <Essentials row={row} status="Called off. This event is not happening." />
      <p className="actions">
        <WayOn />
      </p>
    </>
  );
}

export interface DetailReviews {
  rollup: ReviewRollup;
  reviews: PublicReview[];
  /** The host's and the series' rollups over all their events, or null when the event has none. */
  host: ReviewRollup | null;
  series: ReviewRollup | null;
}

const NEWCOMER_LABEL: Record<PublicReview["newcomerFriendly"], string> = {
  yes: "Newcomer-friendly",
  somewhat: "Somewhat newcomer-friendly",
  no: "Not newcomer-friendly",
};

/** Member reviews: the rollup and the latest visible ones, labelled as members' own words. The operator writes none of them. */
function Reviews({ rollup, reviews }: Pick<DetailReviews, "rollup" | "reviews">) {
  return (
    <Section id="reviews" title="Member reviews">
      <p className="lede">{rollupLine(rollup)}</p>
      <div className="listing">
        {reviews.map((review) => (
          <article className="card" key={review.id}>
            <p>
              <span className="m-date">{review.rating} out of 5</span> · {review.firstName ?? "A member"} ·{" "}
              {NEWCOMER_LABEL[review.newcomerFriendly]}
            </p>
            {review.body ? <p className="description">{review.body}</p> : null}
            {review.hostReply ? <p className="lede">Host reply: {review.hostReply}</p> : null}
          </article>
        ))}
      </div>
      <p className="lede">Reviews are members' own words. {SITE_NAME} does not review events.</p>
    </Section>
  );
}

/** Any address with nothing behind it, not only an event's. */
export function NotFound() {
  return (
    <>
      <Header />
      <h1 className="headline">This page isn't here</h1>
      <p>It may have been taken down, or the link may be wrong. See what's on instead.</p>
      <p className="actions">
        <WayOn />
      </p>
    </>
  );
}

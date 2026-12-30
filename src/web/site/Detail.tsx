import type { PublicReview, ReviewRollup } from "@turnout/contract/app/reviews";
import { GETTING_HOME_TITLE, type GettingHome, METRO_TIMINGS_LINK } from "@turnout/contract/gettingHome";
import { HOST_APP_NAMES, hostApp } from "@turnout/contract/hostLink";
import { LAST_TRAIN } from "@turnout/contract/metro";
import { ticketPrices } from "@turnout/contract/price";
import { ArrowLeft, CalendarPlus, ExternalLink, Map as MapIcon } from "lucide-react";
import type { ReactNode } from "react";
import { formatIst, formatIstDate } from "../../utils/time.js";
import { SITE_NAME } from "../config.js";
import { CategoryTag } from "../map/components/CategoryIcon.js";
import { LAYOUT } from "../map/layout.js";
import { priceWords, readTickets, rupees } from "../price.js";
import { publicSourceUrl } from "../source-url.js";
import type { EventCard, NewcomerDetails } from "../types.js";
import { Header } from "./Header.js";
import { NewcomerFacts } from "./Host.js";
import { rollupLine, shortRollup } from "./rating.js";

const Glyph = ({ as: Icon }: { as: typeof MapIcon }) => (
  <Icon className="i" size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" />
);

/** The day and time an event page prints, and the day alone when the source gave no time. */
export const whenWords = (row: EventCard): string => (row.timeKind === "date-only" ? formatIstDate(row.startsAt) : formatIst(row.startsAt));

/**
 * /e/<id>: what, when, where and price, who hosts it and what a newcomer should expect, with the way out to the source and to the
 * calendar. Only listing-eligible events get one.
 */
export function Detail({
  row,
  host,
  reviews,
  over,
  home,
  invite,
}: {
  row: EventCard;
  host: NewcomerDetails;
  reviews?: DetailReviews;
  /** The date has no year on it and the page stays for good, so a page of an event gone by says so. The map starts from today, so it has no such event. */
  over: boolean;
  /** How to get back from an evening event, in the app's own words. */
  home: GettingHome | null;
  /** On /i/<id>: the invite above the event. Its button is the page's first one, so the way to the source steps back. */
  invite?: ReactNode;
}) {
  const sourceUrl = publicSourceUrl(row.sourceUrl);
  const chat = hostApp(sourceUrl);
  const price = priceWords(row) ?? "Price TBA";
  const tickets = readTickets(row.tickets);
  return (
    <>
      <Header />
      {invite}
      <a className="link back" href="/">
        <Glyph as={ArrowLeft} />
        Back to listing
      </a>
      <h1>{row.title}</h1>
      {over ? <p className="lede">This event is over.</p> : null}
      <dl>
        <dt>When</dt>
        <dd>{whenWords(row)}</dd>
        <dt>Where</dt>
        <dd>
          {row.venueName ?? "Venue TBA"}
          {row.address ? (
            <>
              <br />
              {row.address}
            </>
          ) : null}
        </dd>
        {home ? (
          <>
            <dt>{GETTING_HOME_TITLE}</dt>
            <dd>
              {home.station ? <p>{`${home.station.title}. ${home.station.distance}.`}</p> : null}
              {home.lines.map((line) => (
                <p key={line.about}>{line.text}</p>
              ))}
              {home.station || home.lines.some((line) => line.about === "train") ? (
                <a className="link" href={LAST_TRAIN.url} rel="noopener noreferrer">
                  {METRO_TIMINGS_LINK}
                </a>
              ) : null}
            </dd>
          </>
        ) : null}
        <dt>Price</dt>
        <dd>
          {price}
          {ticketPrices(tickets)?.list ? (
            <ul className="tickets">
              {tickets.map((ticket, at) => (
                // A name can come twice, and the list never changes on the page.
                // biome-ignore lint/suspicious/noArrayIndexKey: server-rendered once, in the source's order
                <li key={at}>
                  {ticket.name}: {rupees(ticket.price)}
                  {ticket.sold_out ? " (sold out)" : null}
                </li>
              ))}
            </ul>
          ) : null}
        </dd>
        <dt>Category</dt>
        <dd>
          <CategoryTag category={row.category} size={LAYOUT.categoryIcon.inline} />
        </dd>
        {host.organiserName && host.organiserSlug ? (
          <>
            <dt>Host</dt>
            <dd>
              <a href={`/o/${host.organiserSlug}`}>{host.organiserName}</a>
              {shortRollup(reviews?.host ?? null) ? ` · ${shortRollup(reviews?.host ?? null)}` : null}
            </dd>
          </>
        ) : null}
        {host.repeats ? (
          <>
            <dt>Repeats</dt>
            <dd>
              {host.repeats}
              {shortRollup(reviews?.series ?? null) ? ` · ${shortRollup(reviews?.series ?? null)}` : null}
            </dd>
          </>
        ) : null}
        <NewcomerFacts facts={over ? { ...host, findUs: null } : host} />
      </dl>
      {row.description ? <p className="description">{row.description}</p> : null}
      <p className="actions">
        {sourceUrl ? (
          <a
            className={`button ${invite ? "secondary" : "primary"} source`}
            href={`/go/${encodeURIComponent(row.publicId)}`}
            rel="nofollow noopener noreferrer"
          >
            {chat ? `Message the host on ${HOST_APP_NAMES[chat]}` : "View source"}
            <Glyph as={ExternalLink} />
          </a>
        ) : null}
        <a className="button secondary" href={`/e/${row.publicId}.ics`}>
          <Glyph as={CalendarPlus} />
          Add to calendar
        </a>
        {over ? null : (
          <a className="button secondary" href={`/map?event=${row.publicId}`}>
            <Glyph as={MapIcon} />
            Show on the map
          </a>
        )}
      </p>
      {reviews ? <Reviews {...reviews} /> : null}
    </>
  );
}

/** /e/<id> of an event the operator called off: which event it was, and that it is not on. Nothing on it leads to going. */
export function CalledOff({ row }: { row: EventCard }) {
  return (
    <>
      <Header />
      <a className="link back" href="/">
        <Glyph as={ArrowLeft} />
        Back to listing
      </a>
      <h1>{row.title}</h1>
      <p className="lede">Called off. This event is not happening.</p>
      <dl>
        <dt>When</dt>
        <dd>{whenWords(row)}</dd>
        <dt>Where</dt>
        <dd>{row.venueName ?? "Venue TBA"}</dd>
      </dl>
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
    <section aria-labelledby="reviews-heading">
      <h2 id="reviews-heading" className="section-heading">
        Member reviews
      </h2>
      {rollup.count === 0 ? (
        <p className="empty">No reviews yet. Only members who went can review.</p>
      ) : (
        <>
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
        </>
      )}
    </section>
  );
}

export function NotFound() {
  return (
    <>
      <Header />
      <h1>Not found</h1>
      <p>No event at this URL.</p>
      <p>
        <a className="link" href="/">
          Back to listing
        </a>
      </p>
    </>
  );
}

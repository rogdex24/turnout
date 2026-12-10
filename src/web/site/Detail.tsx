import { ArrowLeft, CalendarPlus, ExternalLink, Map as MapIcon } from "lucide-react";
import { formatIst, formatIstDate } from "../../utils/time.js";
import { CategoryTag } from "../map/components/CategoryIcon.js";
import { LAYOUT } from "../map/layout.js";
import { publicSourceUrl } from "../source-url.js";
import type { EventCard, NewcomerDetails } from "../types.js";
import { Header } from "./Header.js";
import { NewcomerFacts } from "./Host.js";

const Glyph = ({ as: Icon }: { as: typeof MapIcon }) => (
  <Icon className="i" size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" />
);

/**
 * /e/<id>: what, when, where and price, who hosts it and what a newcomer should expect, with the way out to the source and to the
 * calendar. Only listing-eligible events get one.
 */
export function Detail({ row, host }: { row: EventCard; host: NewcomerDetails }) {
  const sourceUrl = publicSourceUrl(row.sourceUrl);
  const when = row.timeKind === "date-only" ? formatIstDate(row.startsAt) : formatIst(row.startsAt);
  const price = row.isFree ? "Free" : row.priceMin != null ? `₹${row.priceMin}` : "Price TBA";
  return (
    <>
      <Header />
      <a className="link back" href="/">
        <Glyph as={ArrowLeft} />
        Back to listing
      </a>
      <h1>{row.title}</h1>
      <dl>
        <dt>When</dt>
        <dd>{when}</dd>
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
        <dt>Price</dt>
        <dd>{price}</dd>
        <dt>Category</dt>
        <dd>
          <CategoryTag category={row.category} size={LAYOUT.categoryIcon.inline} />
        </dd>
        {host.organiserName && host.organiserSlug ? (
          <>
            <dt>Host</dt>
            <dd>
              <a href={`/o/${host.organiserSlug}`}>{host.organiserName}</a>
            </dd>
          </>
        ) : null}
        {host.repeats ? (
          <>
            <dt>Repeats</dt>
            <dd>{host.repeats}</dd>
          </>
        ) : null}
        <NewcomerFacts facts={host} />
      </dl>
      {row.description ? <p className="description">{row.description}</p> : null}
      <p className="actions">
        {sourceUrl ? (
          <a className="button primary source" href={`/go/${encodeURIComponent(row.publicId)}`} rel="nofollow noopener noreferrer">
            View source
            <Glyph as={ExternalLink} />
          </a>
        ) : null}
        <a className="button secondary" href={`/e/${row.publicId}.ics`}>
          <Glyph as={CalendarPlus} />
          Add to calendar
        </a>
        <a className="button secondary" href={`/map?event=${row.publicId}`}>
          <Glyph as={MapIcon} />
          Show on the map
        </a>
      </p>
    </>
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

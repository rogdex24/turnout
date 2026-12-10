import type { PublicReview, ReviewRollup } from "@turnout/contract/app/reviews";
import { ArrowLeft, CalendarPlus, ExternalLink, Map as MapIcon } from "lucide-react";
import { formatIst, formatIstDate } from "../../utils/time.js";
import { CategoryTag } from "../map/components/CategoryIcon.js";
import { LAYOUT } from "../map/layout.js";
import { publicSourceUrl } from "../source-url.js";
import type { EventCard } from "../types.js";
import { Header } from "./Header.js";

const Glyph = ({ as: Icon }: { as: typeof MapIcon }) => (
  <Icon className="i" size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" />
);

/**
 * /e/<id>: what, when, where and price, with the way out to the source and to the calendar. Only listing-eligible events get one.
 */
export function Detail({ row, reviews }: { row: EventCard; reviews?: DetailReviews }) {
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
      </dl>
      {row.description ? <p className="description">{row.description}</p> : null}
      <p className="actions">
        {sourceUrl ? (
          <a className="button primary source" href={sourceUrl} rel="noopener noreferrer">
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
      {reviews ? <Reviews {...reviews} /> : null}
    </>
  );
}

export interface DetailReviews {
  rollup: ReviewRollup;
  reviews: PublicReview[];
}

const NEWCOMER_LABEL: Record<PublicReview["newcomerFriendly"], string> = {
  yes: "Newcomer-friendly",
  somewhat: "Somewhat newcomer-friendly",
  no: "Not newcomer-friendly",
};

/** "4.6 out of 5 from 38 members who went. 80% said it was newcomer-friendly." Empty when there are no reviews. */
export function rollupLine({ count, averageRating, newcomerFriendly }: ReviewRollup): string {
  if (count === 0 || averageRating === null) return "";
  const people = count === 1 ? "1 member" : `${count} members`;
  const share = Math.round((newcomerFriendly.yes / count) * 100);
  return `${averageRating.toFixed(1)} out of 5 from ${people} who went. ${share}% said it was newcomer-friendly.`;
}

/** Member reviews: the rollup and the latest visible ones, labelled as members' own words. The operator writes none of them. */
function Reviews({ rollup, reviews }: DetailReviews) {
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
          <p className="lede">Reviews are members' own words. Turnout does not review events.</p>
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

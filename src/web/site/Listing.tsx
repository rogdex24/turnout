import { SlidersHorizontal, X } from "lucide-react";
import type { ReactNode } from "react";
import { AREAS, areaLabel } from "../../catalog/area.js";
import { CATEGORIES, categoryLabel } from "../../catalog/category.js";
import { priceWords, rupees } from "../../catalog/price.js";
import { FACET_LABEL, findTag, TAG_FACETS, TAGS, tagId } from "../../catalog/tagVocabulary.js";
import { formatIst, formatIstDate, startOfDayIst } from "../../utils/time.js";
import { photoUrl } from "../api.js";
import { CategoryIcon, CategoryTag } from "../map/components/CategoryIcon.js";
import { LAYOUT } from "../map/layout.js";
import { formatClock, formatWhen, humanize, plural } from "../map/model/format.js";
import { emptyFilters, ordersByDistance } from "../queries.js";
import type { EventCard, FacetCounts, ListingEntry, ListingFilters } from "../types.js";
import { listHref, listingHref, mapHref, NO_DATES, type QuickDates, quickDates, quickDatesOf } from "../viewLinks.js";
import { groupByDay } from "./days.js";
import { Header } from "./Header.js";

/** The quick choices of dates as the row names them. */
const QUICK_LABEL: Record<QuickDates, string> = { today: "Today", tonight: "Tonight", weekend: "This weekend", week: "Next 7 days" };

/** A labelled dropdown whose options carry how many events each would show. */
function Select({
  name,
  label,
  values,
  selected,
  counts,
  all,
  optionLabel = humanize,
}: {
  name: string;
  label: string;
  values: readonly string[];
  selected: string | null;
  counts: Map<string, number>;
  all: string;
  optionLabel?: (value: string) => string;
}) {
  // A value with nothing behind it is still offered when it is the current selection, so the form round-trips
  // instead of silently dropping the filter.
  const options = values.filter((value) => counts.has(value) || value === selected);
  return (
    <label>
      {label}
      <select name={name} defaultValue={selected ?? ""}>
        <option value="">{all}</option>
        {options.map((value) => (
          <option key={value} value={value}>{`${optionLabel(value)} (${counts.get(value) ?? 0})`}</option>
        ))}
      </select>
    </label>
  );
}

/** One dropdown per tag facet that has an event behind it in this window, named by the facet so the URL reads `?skill=beginner`. */
function TagSelects({ filters, facets }: { filters: ListingFilters; facets: FacetCounts }) {
  const selects = TAG_FACETS.flatMap((facet) => {
    const tags = TAGS.filter((tag) => tag.facet === facet);
    const counts = new Map<string, number>();
    for (const tag of tags) {
      const n = facets.tags.get(tagId(facet, tag.slug));
      if (n) counts.set(tag.slug, n);
    }
    const selected = filters.tags[facet] ?? null;
    if (counts.size === 0 && !selected) return [];
    const label = new Map(tags.map((tag) => [tag.slug, tag.label]));
    return [
      <Select
        key={facet}
        name={facet}
        label={FACET_LABEL[facet]}
        values={tags.map((tag) => tag.slug)}
        selected={selected}
        counts={counts}
        all="Any"
        optionLabel={(slug) => label.get(slug) ?? slug}
      />,
    ];
  });
  return selects;
}

/** One thing the listing is narrowed by, in words, and the filters that are left without it. */
interface Narrowing {
  words: string;
  without: ListingFilters;
}

const shortDay = (day: string) => formatIstDate(startOfDayIst(day));

function datesWords({ from, to }: ListingFilters): string | null {
  if (from && to) return from === to ? shortDay(from) : `${shortDay(from)} to ${shortDay(to)}`;
  return from ? `From ${shortDay(from)}` : to ? `Until ${shortDay(to)}` : null;
}

/** What the form has on, in its order. Dates that are a quick choice are left out: that choice is shown as on. */
function narrowings(filters: ListingFilters, quick: QuickDates | null): Narrowing[] {
  const { category, area, source, maxPrice, free, tags } = filters;
  const dates = quick ? null : datesWords(filters);
  const on: (Narrowing | null)[] = [
    category ? { words: categoryLabel(category), without: { ...filters, category: null } } : null,
    area ? { words: area === "other" ? "Other areas" : `In ${areaLabel(area)}`, without: { ...filters, area: null } } : null,
    ...TAG_FACETS.map((facet) => {
      const tag = findTag(facet, tags[facet] ?? "");
      return tag ? { words: tag.label, without: { ...filters, tags: { ...tags, [facet]: undefined } } } : null;
    }),
    dates ? { words: dates, without: { ...filters, ...NO_DATES } } : null,
    maxPrice !== null ? { words: `Under ${rupees(maxPrice)}`, without: { ...filters, maxPrice: null } } : null,
    free ? { words: "Free", without: { ...filters, free: false } } : null,
    source ? { words: `From ${humanize(source)}`, without: { ...filters, source: null } } : null,
  ];
  return on.filter((one) => one !== null);
}

function QuickChoices({ filters, quick, now }: { filters: ListingFilters; quick: QuickDates | null; now: Date }) {
  // What else is on stays on. A venue is a page of its own, so its choices lead to the city's list.
  const rest = { ...filters, venueId: null };
  return (
    <nav className="quick" aria-label="Quick choices">
      {(["today", "tonight", "weekend", "week"] as const).map((choice) => (
        <a
          key={choice}
          className="pill"
          href={listingHref({ ...rest, ...quickDates(choice, now) }, now)}
          aria-current={choice === quick ? "page" : undefined}
        >
          {QUICK_LABEL[choice]}
        </a>
      ))}
      <a className="pill" href={listingHref({ ...rest, free: true }, now)} aria-current={filters.free ? "page" : undefined}>
        Free
      </a>
    </nav>
  );
}

/** The one form, behind a summary that says how many are on. It opens under the whole row and pushes the list down. */
function Filters({
  filters,
  facets,
  on,
  clear,
  action,
}: {
  filters: ListingFilters;
  facets: FacetCounts;
  on: number;
  clear: string;
  /** The page the form comes back to. */
  action: string;
}) {
  return (
    <details className="more">
      <summary className="pill">
        <SlidersHorizontal className="i" size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" />
        {on ? `Filters (${on})` : "Filters"}
      </summary>
      <form action={action} method="get" className="filters">
        <Select
          name="category"
          label="Event type"
          values={CATEGORIES}
          selected={filters.category}
          counts={facets.category}
          all="All types"
          optionLabel={categoryLabel}
        />
        <Select name="area" label="Area" values={AREAS} selected={filters.area} counts={facets.area} all="All areas" />
        <TagSelects filters={filters} facets={facets} />
        <label>
          From <input type="date" name="from" defaultValue={filters.from ?? ""} />
        </label>
        <label>
          To <input type="date" name="to" defaultValue={filters.to ?? ""} />
        </label>
        <label>
          Under ₹
          <input
            type="number"
            name="max_price"
            min={0}
            step={50}
            inputMode="numeric"
            defaultValue={filters.maxPrice != null ? String(filters.maxPrice) : ""}
          />
        </label>
        <label className="check">
          <input name="free" type="checkbox" value="true" defaultChecked={filters.free} /> Free only
        </label>
        {filters.source ? <input type="hidden" name="source" value={filters.source} /> : null}
        <div className="actions">
          <button type="submit" className="button primary">
            Apply
          </button>
          {on ? (
            <a className="link" href={clear}>
              Clear filters
            </a>
          ) : null}
        </div>
      </form>
    </details>
  );
}

/** The picture at the side of a row, over the category's icon, which is what shows when there is none or it fails to load. */
function Picture({ row, eager }: { row: EventCard; eager: boolean }) {
  const photo = photoUrl(row);
  return (
    <span className="picture">
      <CategoryIcon category={row.category} size={LAYOUT.categoryIcon.cover} />
      {photo ? <img src={photo} alt="" loading={eager ? undefined : "lazy"} decoding="async" referrerPolicy="no-referrer" /> : null}
    </span>
  );
}

const Dot = () => <> · </>;

/** One event of the listing, under its day's heading, so its line starts with the time. `dated`: it stands under none. The title's link covers the card. */
export function EventRow({ row, moreDates, eager, dated }: ListingEntry & { eager: boolean; dated: boolean }) {
  const timed = row.timeKind === "timed";
  const when = dated ? formatWhen(row.startsAt, row.timeKind) : timed ? formatClock(row.startsAt) : null;
  const price = priceWords(row);
  return (
    <article className="card event">
      <div>
        <h3>
          <a href={`/e/${row.publicId}`}>{row.title}</a>
        </h3>
        {when || row.venueName ? (
          <p className="meta at">
            {when ? <span className="m-date">{when}</span> : null}
            {when && row.venueName ? <Dot /> : null}
            {row.venueName}
          </p>
        ) : null}
        <p className="meta">
          {price ? (
            <>
              <span className="m-price">{price}</span>
              <Dot />
            </>
          ) : null}
          <CategoryTag category={row.category} />
          {moreDates > 0 ? ` · +${plural(moreDates, "more date")}` : ""}
        </p>
      </div>
      <Picture row={row} eager={eager} />
    </article>
  );
}

/** How many pictures are asked for at once. The rest wait until they are near the screen. */
const EAGER_PICTURES = 4;

function Days({ entries, now }: { entries: ListingEntry[]; now: Date }) {
  let shown = 0;
  return groupByDay(entries, now).map(({ day, name, date, entries: group }) => (
    <section key={day} className="day" aria-labelledby={`day-${day}`}>
      <h2 id={`day-${day}`}>
        {name}
        {date ? <span className="meta"> {date}</span> : null}
      </h2>
      {group.map((entry) => {
        shown += 1;
        return <EventRow key={entry.row.id} {...entry} eager={shown <= EAGER_PICTURES} dated={false} />;
      })}
    </section>
  ));
}

/** One event: its title as the link, then date, time-of-day, price, venue and category, each in its own quiet style. */
/** `lead` stands above the title: the number and the line of a pick. */
export function Card({ row, moreDates, lead }: ListingEntry & { lead?: ReactNode }) {
  const when = row.timeKind === "date-only" ? formatIstDate(row.startsAt) : formatIst(row.startsAt);
  const price = priceWords(row);
  const runs = moreDates > 0 ? ` · +${moreDates} more date${moreDates === 1 ? "" : "s"}` : "";
  return (
    <article className="card">
      {lead}
      <h2>
        <a href={`/e/${row.publicId}`}>{row.title}</a>
      </h2>
      <p className="meta">
        <span className="m-date">{when}</span>
        {row.venueName ? <> · {row.venueName}</> : null}
        {price ? (
          <>
            {" "}
            · <span className="m-price">{price}</span>
          </>
        ) : null}
        {runs}
        {" · "}
        <CategoryTag category={row.category} />
      </p>
    </article>
  );
}

/** Where to go from a list with nothing in it. */
export interface NextList {
  label: string;
  href: string;
}

const NOTHING: Record<QuickDates, string> = {
  today: "Nothing is listed for today.",
  tonight: "Nothing is listed for tonight.",
  weekend: "Nothing is listed for this weekend.",
  week: "Nothing is listed for the next seven days.",
};

/** The listing and the programmatic pages (area, category, today, weekend, venue): the same page with a different heading. */
export function Listing({
  entries,
  capped,
  filters,
  facets,
  now,
  heading,
  lede,
  at,
  picks,
  next,
}: {
  entries: ListingEntry[];
  /** There are more than one page lists. */
  capped: boolean;
  filters: ListingFilters;
  facets: FacetCounts;
  now: Date;
  heading: string;
  lede: string | null;
  /** The page's own path when it is a venue's. */
  at?: string;
  /** The band that leads to the picks. It shows only while nothing is chosen. */
  picks?: ReactNode;
  /** Offered when nothing is listed for the days the page is about. */
  next: NextList | null;
}) {
  const shared = { category: filters.category, area: filters.area, free: filters.free };
  const quick = quickDatesOf(filters, now);
  const on = narrowings(filters, quick);
  // Asked for in the address only: the form has no field for them.
  const asked = filters.organiserId !== null || filters.lat !== null || filters.newcomerFriendly === true;
  const clear = listingHref({ ...emptyFilters(), ...(quick ? quickDates(quick, now) : NO_DATES) }, now, at);
  // /free is a page about free events, not a list someone narrowed.
  const freePage = filters.free && on.length === 1 && !quick && !asked;
  // Tonight has no field of its own, so its form comes back to it. A venue's stays at the venue.
  const action = at ?? (quick === "tonight" ? "/tonight" : "/");
  const count = plural(entries.length, "event");
  return (
    <div className="front">
      <Header view={{ current: "list", list: listHref(shared), map: mapHref(shared) }} />
      <h1>{heading}</h1>
      {lede ? <p className="lede">{lede}</p> : null}
      <div className="choices">
        <QuickChoices filters={filters} quick={quick} now={now} />
        <Filters filters={filters} facets={facets} on={on.length} clear={clear} action={action} />
      </div>
      {on.length === 0 && !quick && !asked ? picks : null}
      {on.length || capped ? (
        <p className="on">
          {entries.length ? <span className="meta">{capped ? `First ${count}` : count}</span> : null}
          {on.map(({ words, without }) => (
            <a key={words} className="pill" href={listingHref(without, now, at)}>
              <span className="sr-only">Remove </span>
              {words}
              <X className="i" size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" />
            </a>
          ))}
        </p>
      ) : null}
      {entries.length === 0 ? (
        <div className="nothing">
          {(on.length === 0 || freePage) && !asked ? (
            <>
              <p>{freePage ? "Nothing free is listed for the next seven days." : NOTHING[quick ?? "week"]}</p>
              {next ? <a className="button secondary" href={next.href}>{`See ${next.label}`}</a> : null}
            </>
          ) : (
            <>
              <p>No events match these filters.</p>
              <a className="button secondary" href={clear}>
                Clear filters
              </a>
            </>
          )}
        </div>
      ) : ordersByDistance(filters) ? (
        <section className="day">
          {entries.map((entry, index) => (
            <EventRow key={entry.row.id} {...entry} eager={index < EAGER_PICTURES} dated />
          ))}
        </section>
      ) : (
        <Days entries={entries} now={now} />
      )}
    </div>
  );
}

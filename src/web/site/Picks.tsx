import { type Edition, editionTitle } from "@turnout/contract/editions";
import { Mark } from "@web/ui/components/brand";
import { ArrowRight } from "lucide-react";
import { formatIstDate, startOfDayIst } from "../../utils/time.js";
import type { PublicEdition } from "../editions.js";
import { Header } from "./Header.js";
import { Card } from "./Listing.js";

const dayName = (day: string) => formatIstDate(startOfDayIst(day));

export function editionName({ edition, items }: PublicEdition): string {
  const days: Pick<Edition, "title" | "first_day" | "last_day"> = {
    title: edition.title,
    first_day: edition.firstDay,
    last_day: edition.lastDay,
  };
  return editionTitle(days, items.length);
}

export function editionDates({ edition: { firstDay, lastDay } }: PublicEdition): string {
  return firstDay === lastDay ? dayName(firstDay) : `${dayName(firstDay)} to ${dayName(lastDay)}`;
}

/** What a chat shows under the title when the link is pasted. */
export function editionSummary(page: PublicEdition): string {
  if (page.over) return "This edition is over.";
  const { intro } = page.edition;
  return `${editionDates(page)}, picked by hand. ${intro ?? page.items.map(({ event }) => event.title).join(", ")}`;
}

const All = () => (
  <a className="link" href="/">
    See everything that's on
    <ArrowRight className="i" size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" />
  </a>
);

/** /picks/<slug>: a few events a person chose, each with their line, and then the end. */
export function PicksPage({ page }: { page: PublicEdition }) {
  const { edition, items, picked, over } = page;
  const gone = picked - items.length;
  return (
    <>
      <Header />
      <h1>{editionName(page)}</h1>
      <p className="lede">{`${editionDates(page)}. Picked by hand.`}</p>
      {over ? (
        <p>This edition is over.</p>
      ) : (
        <>
          {edition.intro ? <p className="description">{edition.intro}</p> : null}
          <ol className="listing picks">
            {items.map(({ line, event }, index) => (
              <li key={event.id}>
                <Card
                  row={event}
                  moreDates={0}
                  lead={
                    <p className="pick">
                      <span className="pick-number">{index + 1}</span>
                      <span>{line}</span>
                    </p>
                  }
                />
              </li>
            ))}
          </ol>
          {gone > 0 ? (
            <p className="lede">{`${gone} of the ${picked} picks ${gone === 1 ? "has" : "have"} started or ${gone === 1 ? "is" : "are"} no longer listed.`}</p>
          ) : null}
          <p className="lede">That is all of them.</p>
        </>
      )}
      <All />
    </>
  );
}

/** The way to the current picks from the front page. */
export function PicksBand({ page }: { page: PublicEdition }) {
  return (
    <a className="card band" href={`/picks/${page.edition.slug}`}>
      <Mark className="i" size={24} />
      <span>
        <strong>{editionName(page)}</strong>
        <span className="meta">{`${editionDates(page)}. Picked by hand.`}</span>
      </span>
      <ArrowRight className="i" size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" />
    </a>
  );
}

/** /picks when there is no edition. */
export function NoPicks() {
  return (
    <>
      <Header />
      <h1>Picks</h1>
      <p className="lede">There are no picks right now.</p>
      <All />
    </>
  );
}

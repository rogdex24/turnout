import type { ReviewRollup } from "@turnout/contract/app/reviews";
import { withReferral } from "@turnout/contract/referral";
import { ArrowLeft } from "lucide-react";
import { SKILL_LEVEL_LABELS, type SkillLevel, TYPICAL_SIZE_LABELS, type TypicalSize } from "../../catalog/organiser.js";
import { parseCategories } from "../queries.js";
import type { ListingEntry, NewcomerDetails, OrganiserPageRow } from "../types.js";
import { Header } from "./Header.js";
import { Card } from "./Listing.js";
import { rollupLine } from "./rating.js";

type Facts = Pick<NewcomerDetails, "newcomerNote" | "skillLevel" | "whatToBring" | "typicalSize" | "languages">;

/** The newcomer details as rows of a page's <dl>. Nothing renders for a field the host has not filled. */
export function NewcomerFacts({ facts }: { facts: Facts }) {
  const languages = parseCategories(facts.languages);
  return (
    <>
      {facts.newcomerNote ? (
        <>
          <dt>Going alone</dt>
          <dd className="description">{facts.newcomerNote}</dd>
        </>
      ) : null}
      {facts.skillLevel ? (
        <>
          <dt>Skill level</dt>
          <dd>{SKILL_LEVEL_LABELS[facts.skillLevel as SkillLevel] ?? facts.skillLevel}</dd>
        </>
      ) : null}
      {facts.whatToBring ? (
        <>
          <dt>Bring</dt>
          <dd>{facts.whatToBring}</dd>
        </>
      ) : null}
      {facts.typicalSize ? (
        <>
          <dt>Group size</dt>
          <dd>{TYPICAL_SIZE_LABELS[facts.typicalSize as TypicalSize] ?? facts.typicalSize}</dd>
        </>
      ) : null}
      {languages.length ? (
        <>
          <dt>Languages</dt>
          <dd>{languages.join(", ")}</dd>
        </>
      ) : null}
    </>
  );
}

export const instagramUrl = (handle: string): string => `https://www.instagram.com/${encodeURIComponent(handle)}/`;

/** /o/<slug>: who the host is, what a newcomer should expect, and their upcoming dates. */
export function OrganiserPage({
  organiser,
  entries,
  rating,
}: {
  organiser: OrganiserPageRow;
  entries: ListingEntry[];
  /** Member reviews over all the host's events. */
  rating?: ReviewRollup;
}) {
  const o = organiser;
  // An empty <dl> would still draw its card.
  const hasFacts = o.newcomerNote || o.skillLevel || o.whatToBring || o.typicalSize || o.instagram || o.website || o.languages !== "[]";
  return (
    <>
      <Header />
      <a className="link back" href="/">
        <ArrowLeft className="i" size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" />
        Back to listing
      </a>
      <h1>{organiser.name}</h1>
      <p className="lede">{`Upcoming events hosted by ${organiser.name}.`}</p>
      {rating && rollupLine(rating) ? <p className="lede">{`Member reviews: ${rollupLine(rating)}`}</p> : null}
      {hasFacts ? (
        <dl>
          <NewcomerFacts facts={organiser} />
          {organiser.instagram ? (
            <>
              <dt>Instagram</dt>
              <dd>
                <a href={instagramUrl(organiser.instagram)} rel="noopener noreferrer">
                  {`@${organiser.instagram}`}
                </a>
              </dd>
            </>
          ) : null}
          {organiser.website && URL.canParse(organiser.website) ? (
            <>
              <dt>Website</dt>
              <dd>
                <a href={withReferral(organiser.website)} rel="noopener noreferrer">
                  {new URL(organiser.website).hostname}
                </a>
              </dd>
            </>
          ) : null}
        </dl>
      ) : null}
      <section className="listing">
        {entries.length ? (
          entries.map((entry) => <Card key={entry.row.id} {...entry} />)
        ) : (
          <p className="empty">No upcoming dates posted yet.</p>
        )}
      </section>
    </>
  );
}

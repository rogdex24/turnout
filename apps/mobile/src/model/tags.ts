import { findTag, isTagFacet, type TagFacet } from "@turnout/contract/tags";

export interface TagLabel {
  id: string;
  facet: TagFacet;
  slug: string;
  label: string;
}

/** An event's tag ids (`skill:beginner`) as labels, in the order given. An id this build does not know is dropped. */
export function tagLabels(ids: readonly string[]): TagLabel[] {
  return ids.flatMap((id) => {
    const [facet = "", slug = ""] = id.split(":", 2);
    const tag = isTagFacet(facet) ? findTag(facet, slug) : undefined;
    return tag ? [{ id, facet: tag.facet, slug: tag.slug, label: tag.label }] : [];
  });
}

/** The tags a newcomer looks for first, shown as badges on a card. */
export const NEWCOMER_BADGES: readonly string[] = ["audience:solo-friendly", "skill:beginner"];

export function newcomerBadges(ids: readonly string[]): TagLabel[] {
  return tagLabels(NEWCOMER_BADGES.filter((id) => ids.includes(id)));
}

/**
 * The tag vocabulary and the rules that put an event's tags on it. Pure: no zod and no database, so the server, the app and a
 * browser bundle share one copy. The server's `src/catalog/tag.ts` seeds these rows into the `tag` table.
 *
 * A tag says what a newcomer filters on beyond the category: the activity, who it is for, the skill level, the language, the
 * setting and who may get in. Category stays the one-per-event classification; tags are many per event and never repeat it.
 * Like category, tags are decided once at ingest from the source's labels and the title, and stored.
 */

export const TAG_FACETS = ["activity", "audience", "skill", "language", "setting", "access"] as const;

export type TagFacet = (typeof TAG_FACETS)[number];

export interface TagDef {
  facet: TagFacet;
  slug: string;
  label: string;
  /** Tested against the folded labels and title. Every matching tag applies, not only the first. */
  pattern: RegExp;
}

/** The facet as a filter names it. */
export const FACET_LABEL: Record<TagFacet, string> = {
  activity: "Activity",
  audience: "Good for",
  skill: "Skill level",
  language: "Language",
  setting: "Setting",
  access: "Access",
};

const t = (facet: TagFacet, slug: string, label: string, pattern: RegExp): TagDef => ({ facet, slug, label, pattern });

export const TAGS: readonly TagDef[] = [
  t("activity", "running", "Running", /\brunn(ing|ers?)\b|\bmarathon\b|\b(fun|night|\d+k) run\b|\brun club\b|\bjog(ging)?\b/),
  t("activity", "cycling", "Cycling", /\bcycl(ing|ists?|othon)\b|\bbike rides?\b/),
  t("activity", "trekking", "Trekking and hiking", /\btrek(s|king)?\b|\bhik(e|es|ing)\b/),
  t("activity", "yoga", "Yoga and meditation", /\byoga\b|\bmeditation\b|\bbreathwork\b/),
  t("activity", "dance", "Dance", /\bdanc(e|es|ing)\b|\bsalsa\b|\bbachata\b|\bzumba\b/),
  t("activity", "board-games", "Board games", /\bboard ?gam(e|es|ing)\b|\btabletop\b|\bd&d\b|\bdungeons\b/),
  t("activity", "quiz", "Quiz and trivia", /\bquiz(zes|zing)?\b|\btrivia\b/),
  t("activity", "open-mic", "Open mic", /\bopen[\s-]?mics?\b/),
  t("activity", "karaoke", "Karaoke", /\bkaraoke\b/),
  t("activity", "pottery", "Pottery", /\bpotter(y|s)\b|\bclay\b|\bceramics?\b/),
  t("activity", "painting", "Painting and sketching", /\bpaint(ing)?\b|\bsketch(ing)?\b|\bwatercolou?rs?\b|\bacrylics?\b/),
  t("activity", "book-club", "Book club", /\bbook ?clubs?\b|\breading (circle|club)s?\b|\bsilent reading\b/),
  t("activity", "writing", "Writing and poetry", /\bpoetry\b|\bpoets?\b|\bwriting\b|\bwriters?\b|\bspoken word\b|\bmushaira\b/),
  t("activity", "photography", "Photography", /\bphotograph(y|ers?)\b|\bphoto ?walks?\b/),
  t("activity", "walks", "Walks and tours", /\b(heritage|history|food|nature|photo|bird(ing)?) walks?\b|\bwalking tours?\b/),
  t("activity", "networking", "Networking", /\bnetworking\b|\bmixers?\b|\bfounders?\b|\bstart[\s-]?ups?\b/),
  t(
    "activity",
    "tech",
    "Tech",
    /\btech\b|\bai\b|\bdevelopers?\b|\bhackathons?\b|\bcoding\b|\bweb3\b|\bblockchain\b|\bdata science\b|\bmachine learning\b|\bllms?\b|\bgpu\b/,
  ),
  t("activity", "chess", "Chess", /\bchess\b/),
  t("activity", "volunteering", "Volunteering", /\bvolunteer(s|ing)?\b|\bclean[\s-]?up drives?\b/),
  t(
    "audience",
    "solo-friendly",
    "Solo-friendly",
    /\bsolo[\s-]?(friendly|travell?ers?|goers?)\b|\bgoing solo\b|\bcome (solo|alone)\b|\bnewcomers?\b|\bnew (to|in) (the )?(city|hyderabad|town)\b|\bmake (new )?friends\b|\bmeet (new )?people\b|\bstrangers\b/,
  ),
  t("audience", "family", "Families", /\bfamil(y|ies)\b|\bparents?\b|\bparenting\b/),
  t("audience", "women", "Women", /\bwomen'?s?\b|\bladies\b|\bgirls'?\b|\bfemale\b/),
  t("audience", "students", "Students", /\bstudents?\b|\bcollege\b|\bcampus\b|\buniversit(y|ies)\b/),
  t("audience", "professionals", "Professionals", /\bprofessionals?\b|\bcorporates?\b|\bexecutives?\b|\bcareers?\b/),
  // What a person out for an evening is not looking for. The app lists these apart, at the end. A conference is one only when it is
  // plainly for a profession: a student or a developer conference is something people go to.
  t(
    "audience",
    "trade",
    "Trade and jobs",
    /\w*expos?\b|\btrade (fair|show)s?\b|\b(property|franchise|industrial) (show|fair|exhibition)s?\b|\b(job|career|recruitment|hiring|education|admissions?|master'?s) (fair|drive|mela)s?\b|\bwalk[\s-]?in (drive|interview)s?\b|(?<!\bon )\bsale\b(?! to\b)|\b(fashion|wedding|bridal|jewell?ery|lifestyle|festive|silks?|sarees?|handlooms?)\b[^\n]{0,30}\b(exhibition|fair|mela)s?\b|\b(training institutes?|online training)\b|\bmedicall\b|\bcable net\b|\bpharma\b|\bagri\w* (show|summit)\b|\bcme\b|\bconference of the\b[^\n]{0,40}\bassociation\b|\b(medical|clinical|nutrition|surgical|dental)\b[^\n]{0,20}\bcongress\b/,
  ),
  t("audience", "lgbtq", "LGBTQ+", /\blgbt\w*|\bqueer\b|\bpride (walk|march|month|party|meetup|meet)\b/),
  t(
    "skill",
    "beginner",
    "Beginner-friendly",
    /\bbeginners?'?\b|\bno (prior )?experience\b|\bfirst[\s-]?timers?\b|\bintro(duction)? to\b|\b101\b|\bbasics\b|\bnewbies?\b|\blearn to\b/,
  ),
  t("skill", "all-levels", "All levels", /\ball (skill |experience )?levels\b/),
  t("skill", "intermediate", "Intermediate", /\bintermediate\b/),
  t("skill", "advanced", "Advanced", /\badvanced\b/),
  t("language", "english", "English", /\benglish\b/),
  t("language", "hindi", "Hindi", /\bhindi\b/),
  t("language", "telugu", "Telugu", /\btelugu\b/),
  t("language", "urdu", "Urdu", /\burdu\b|\bdakhni\b|\bmushaira\b/),
  t("language", "tamil", "Tamil", /\btamil\b/),
  t("language", "kannada", "Kannada", /\bkannada\b/),
  t("language", "malayalam", "Malayalam", /\bmalayalam\b/),
  t(
    "setting",
    "outdoor",
    "Outdoor",
    /\boutdoors?\b|\bopen[\s-]?air\b|\bunder the stars\b|\bstargazing\b|\bcamping\b|\bpicnic\b|\btrek(s|king)?\b|\bhik(e|es|ing)\b|\bmarathon\b|\bcyclothon\b|\blakeside\b|\bbird(ing| ?watching)\b|\bnature walks?\b/,
  ),
  t("setting", "rooftop", "Rooftop", /\brooftop\b|\bterrace\b/),
  t("setting", "cafe", "Cafe", /\bcafes?\b/),
  t("access", "women-only", "Women only", /\b(women|ladies|girls)[\s-]?only\b|\bonly for (women|ladies|girls)\b/),
  t("access", "adults-only", "18+", /(?<!\d)(18|21) ?\+|\badults?[\s-]?only\b/),
  t("access", "members-only", "Members only", /\bmembers[\s-]?only\b/),
  t("access", "wheelchair", "Wheelchair accessible", /\bwheelchair\b/),
];

/** The id a tag row has in every database: readable and fixed, like the city's, so seeds, fixtures and URLs agree. */
export const tagId = (facet: TagFacet, slug: string): string => `${facet}:${slug}`;

export const isTagFacet = (value: string): value is TagFacet => (TAG_FACETS as readonly string[]).includes(value);

export const findTag = (facet: TagFacet, slug: string): TagDef | undefined => TAGS.find((tag) => tag.facet === facet && tag.slug === slug);

/** Source labels that say nothing (the same noise the category rules skip). */
const NOISE = /^(hyderabad|other|personal|general|events?|india|telangana)$/i;

/** Styled unicode ("𝐏𝐎𝐓𝐓𝐄𝐑𝐘"), accents ("café") and HTML entities fold to plain lower-case words. */
function fold(text: string): string {
  return text.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").toLowerCase();
}

/** Every tag the source's labels and the event's title support, in vocabulary order. */
export function deriveTags(labels: string[], title: string, tags: string[] = []): TagDef[] {
  const usable = [...labels, ...tags]
    .flatMap((label) => label.split(","))
    .map((label) => label.trim())
    .filter((label) => label && !NOISE.test(label));
  const text = fold([...usable, title].join(" \n "));
  return TAGS.filter((tag) => tag.pattern.test(text));
}

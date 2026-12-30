/**
 * Canonical event categories.
 *
 * Sources do not agree on a vocabulary. BookMyShow publishes genre labels
 * ("Comedy Shows", "Classic,Drama,Theatre"), MeraEvents mixes city names into
 * the same field, Luma sends the name of the calendar an event was posted to
 * ("GPU Calendar"), AllEvents puts "workshops" on stand-up, and District gives us
 * nothing at all.
 * The site filters on one enum, so each event is classified into it once at
 * ingest and the result stored, the same way `area` is.
 *
 * Labels decide it when they say anything useful. Otherwise the title does. A
 * title that says nothing ("Going Nowhere") leaves it to the venue, for the few
 * venues that put on one kind of evening. When none of them says, it is "other":
 * a wrong kind is worse than none. AllEvents' labels are too noisy to go first, so
 * its adapter reads the few that hold and sync asks them last (`fallbackKind`).
 */

export const CATEGORIES = [
  "comedy",
  "music",
  "theatre",
  "workshop",
  "sports",
  "food",
  "nightlife",
  "community",
  "kids",
  "film",
  "other",
] as const;

export type Category = (typeof CATEGORIES)[number];

/**
 * Checked in order, first match wins, so the order encodes precedence. Kids
 * leads because a children's show is a kids' event whatever else it is. Comedy
 * precedes theatre because a standup show carries both labels. Food precedes
 * workshop so a cooking class files under food, where a reader would look for
 * it. Words of a dance or an instrument come after workshop, because a guitar
 * class is a class. Community precedes nightlife so a "startup club" is not a
 * night out. New Year parties come before both, because most are called a
 * carnival, and after food and workshop, because a brunch that day is a brunch.
 */
const RULES: { category: Category; pattern: RegExp }[] = [
  { category: "kids", pattern: /\bkids?\b|\bchildren'?s?\b|\btoddler\b|\bfamily fun\b|\bstory\s?time\b|\bplay ?school\b/ },
  {
    category: "comedy",
    pattern:
      /\bcomedy\b|\bcomic\b(?! ?con(vention)?\b)|\bstand[\s.\u2010-\u2015-]{0,3}ups?\b(?! paddl)|\blaughs\b|\bimprov\b|\bopen mic\b|\bhumour\b|\bhumor\b|\broast\b|\bfunnies\b/,
  },
  {
    category: "sports",
    pattern:
      /\bsports?\b|\bmarathon\b|\b(du|tri)athlon\b|(?<!\blimited )\brun(ning|s)?\b|\bcycling\b|\bcricket\b|\bfootball\b|\bpickleball\b|\bbadminton\b|\btennis\b|\bvolleyball\b|\bbasketball\b|\bkabaddi\b|\bgolf\b|\bchess\b|\btournament\b|\byoga\b|\bfitness\b|\btrek(king)?\b|\bhike\b|\bhiking\b|\bboulder(ing)?\b|\bclimb(ing)?\b|\bcyclothon\b|\bgymnastics\b|\bswim(ming)?\b|\bskat(e|ing)\b/,
  },
  { category: "film", pattern: /\bfilm\b|\bmovie\b|\bcinema\b|\bscreening\b|\bdocumentary\b/ },
  {
    category: "theatre",
    pattern:
      /\btheatre\b|\btheater\b|\bdrama\b|\bplay\b|\bnatak\b|\bmonologue\b|\bmusical\b|\bmythological\b|\bperformances?\b|\bstorytelling\b|\bdance\b|\bballet\b|\brecital\b/,
  },
  {
    category: "music",
    pattern:
      /\bmusic\b|\bconcert\b|\bgig\b|\blive band\b|\blive at\b|\bunplugged\b|\bsymphony\b|\bqawwali\b|\bghazal\b|\bsufi\b|\bcarnatic\b|\bhindustani\b|\bjam(ming|mers)?\b|\bsing(ing|er)?\b|\bv?dj\b|\bsunburn\b|\bband [\w']+ live\b|\blive\b[ .:-]+band\b/,
  },
  {
    category: "food",
    pattern:
      /\bfood\b|\bdining\b|\bculinary\b|\bbaking\b|\bbake\b|\bcook(ing|out)?\b|\bbrunch\b|\bwine\b(?! glass)|\bbeer\b|\btasting\b|\bbrewery\b|\bcafe\b|\bpotluck\b|\bsupper\b|\bhi[\s-]?tea\b|\bhigh tea\b|\bhot ?pot\b|\bbuffet\b|\bpizza\b|\bsushi\b|\bpasta\b|\bdessert\b|\bcake\b|\bchocolate\b|\btiramisu\b|\bbiryani\b|\bbarbeque\b|\bchristmas( eve)? dinner\b|\bbarbecue\b|\bbbq\b|\bhibachi\b|\bset menu\b/,
  },
  {
    category: "workshop",
    pattern:
      /\bworkshops?\b|\bmasterclass(es)?\b|\bbootcamp\b|\btraining\b|\bclass(es)?\b|\bcertification\b|\bhands[\s-]?on\b|\bpottery\b|\bclay\b|\bceramic\b|\bpaint(ing)?\b|\bcraft(ing)?\b|\bcalligraphy\b|\bphotography\b|\bdiy\b|\bmake your own\b|\bart\b|\bsketch(ing)?\b|\bdoodle\b|\bresin\b|\bterrarium\b|\bscrapbook\b|\bknit(ting)?\b|\bcrochet\b|\bcandle\b|\bjournal(ing|ling)?\b|\bmacrame\b|\bembroidery\b|\btufting\b|\bmehendi\b|\bmaking\b|\bdecorat(e|ing)\b|\bkintsugi\b|\bikebana\b|\borigami\b|\bfloral\b|\bflower\b|\bplant(er|ing)?\b|\bgarden(ing)?\b|\bmosaic\b|\bsculpt(ing|ure)?\b|\bpoetry\b|\bwriting\b|\btarot\b|\bastrology\b|\b(ai|crash|certificate) course\b/,
  },
  {
    category: "theatre",
    pattern: /\btheatrical\b|\bnatya\b|\bkathak\b|\bkuchipudi\b|\bbharatanatyam\b|\bmagician\b|\bmagic show\b/,
  },
  {
    category: "music",
    pattern:
      /\bjazz\b|\borchestral?\b|\bkirtan\b|\bbhajans?\b|\bmehfil\b|\bbansuri\b|\bguitar\b|\bdrums?\b|\bsongwriters?\b|\bfolk night\b/,
  },
  // Not one spent in prayer or at a meetup or a fair, and not another calendar's new year. A "fest" on that night is often a church's.
  {
    category: "nightlife",
    pattern:
      /^(?!.*\b(worship|prayers?|church|service|puja|pooja|satsang|meditation|retreat|fest|resolutions?|meet[\s-]?ups?|networking|mixer|\w*expos?|exhibitions?|conferences?|summits?|conclave|seminar|talks?|panel|discussion|quiz|trivia|board ?gam(e|ing)|gaming|gamers?|hackathon|start[\s-]?ups?|founders?|entrepreneurs?|book club|volunteer(ing)?|fundrais(er|ing)|blood donation|flea|mela)\b).*(\bnye\b|\bny (festa|bash|party)\b|(?<!\b(lunar|chinese|telugu|tamil|islamic|hindu|persian|parsi) )\bnew ?year('?s)?( \d{4}| eve| bash| party| gala| carnival| celebrations?| countdown)\b)/,
  },
  {
    category: "community",
    pattern:
      /\bmeetups?\b|\bmeet[\s-]?ups?\b|\bnetworking\b|\bcommunity\b|\bconferences?\b|\bsummits?\b|\bseminar\b|\bexhibitions?\b|\w*expos?\b|\bcongress\b|\bsymposium\b|\bconvergence\b|\bmedicall\b|\bmela\b|\bfair (in|\d{4})\b|\b(agri|design|business|property|auto|trade) show\b|\bbusiness awards\b|\bcomic ?con(vention)?\b|\bblood donation\b|\bentrepreneurs?\b|\bvizha\b|\bhackathon\b|\bdemo\b|\bstart[\s-]?ups?\b|\bfounders?\b|\bpitch\b|\bconclave\b|\bsocial\b|\bboard ?gam(e|ing)\b|\bquiz\b|\btrivia\b|\bbook club\b|\bdiscussion\b|\bpanel\b|\btalks?\b|\bvolunteer(ing)?\b|\bfundrais(er|ing)\b|\bgamers?\b|\bgaming\b|\bcarnival\b|\bfest(ival)?\b|\bflea\b|\bconnect\b|\bmixer\b|\bcohort\b|\bforum\b/,
  },
  {
    category: "nightlife",
    pattern:
      /\bnightlife\b|\bnight ?club\b|\bclubbing\b|\bparty\b|\bafter[\s-]?party\b|\bpub\b|\bcocktail\b|\bladies night\b|\brooftop\b|\bkaraoke\b/,
  },
];

/**
 * Venues whose name says what is on when the title does not. An exhibition centre is not one: HITEX also has concerts and a
 * Christmas park, so a fair there is told by its title.
 */
const VENUE_RULES: { category: Category; pattern: RegExp }[] = [
  { category: "comedy", pattern: /\bcomedy (club|theatre|theater)\b/ },
  { category: "music", pattern: /\bhard rock cafe\b/ },
];

/** Source labels that carry no category meaning and would otherwise mislead. */
const NOISE = /^(hyderabad|other|personal|general|events?|india|telangana)$/i;

function usableLabels(labels: string[]): string {
  return labels
    .flatMap((label) => label.split(","))
    .map((label) => label.trim())
    .filter((label) => label && !NOISE.test(label))
    .join(" ")
    .toLowerCase();
}

/**
 * Classifies an event, preferring source labels, then the title, then the
 * venue's name. Returns "other" when none says anything recognisable.
 */
export function classify(labels: string[], title: string, tags: string[] = [], venueName: string | null = null): Category {
  const match = (rules: typeof RULES, text: string) => rules.find(({ pattern }) => pattern.test(text))?.category;
  return (
    match(RULES, usableLabels([...labels, ...tags])) ??
    match(RULES, foldTitle(title)) ??
    match(VENUE_RULES, foldTitle(venueName ?? "")) ??
    "other"
  );
}

/** Titles arrive styled ("\u{1D416}\u{1D40E}\u{1D411}\u{1D40A}\u{1D412}\u{1D407}\u{1D40E}\u{1D40F}") and HTML-escaped; fold both so the rules see plain words. */
function foldTitle(title: string): string {
  return title
    .normalize("NFKC")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|\u2019/g, "'")
    .toLowerCase();
}

export function isCategory(value: string): value is Category {
  return (CATEGORIES as readonly string[]).includes(value);
}

/** The Phosphor glyph for each category, the same on the map, its filters and the listing (DESIGN.md, Icons). The sprite is built from these names. */
export const CATEGORY_ICON: Record<Category, string> = {
  comedy: "microphone-stage",
  music: "music-notes",
  theatre: "mask-happy",
  workshop: "palette",
  sports: "sneaker-move",
  food: "bowl-food",
  nightlife: "martini",
  community: "users-three",
  kids: "puzzle-piece",
  film: "film-slate",
  other: "sparkle",
};

/** A stored category as the sprite and the tint tokens know it; anything unknown reads as "other". */
export const iconCategory = (value: string): Category => (isCategory(value) ? value : "other");

/** "Comedy": the word for a category, as a native select option shows it (an option cannot hold an icon). */
export const categoryLabel = (value: string): string => `${value.charAt(0).toUpperCase()}${value.slice(1)}`;

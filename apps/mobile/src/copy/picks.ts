/** Every user-facing string lives under src/copy. The picks: Home's card and the edition screen. */
export const picks = {
  byHand: "Picked by hand",
  dates: (first: string, last: string) => (first === last ? first : `${first} to ${last}`),
  cardLabel: (title: string, dates: string) => `${title}. ${dates}. Picked by hand. Opens the list.`,
  number: (n: number, of: number) => `${n} of ${of}`,
  share: "Share these picks",
  shareMessage: (title: string, url: string) => `${title}, on Turnout: ${url}`,
  loading: "Loading the picks",
  gone: (gone: number, picked: number) =>
    gone === 1
      ? `1 of the ${picked} picks has started or is no longer listed.`
      : `${gone} of the ${picked} picks have started or are no longer listed.`,
  end: "That's all of them.",
  over: { title: "These picks are over", body: "They have started or are no longer listed. See what's on now.", action: "See what's on" },
  notFound: { title: "These picks aren't here", body: "The link may be old. See what's on now.", action: "See what's on" },
} as const;

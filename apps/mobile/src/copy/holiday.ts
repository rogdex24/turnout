/** Every user-facing string lives under src/copy. A long holiday break: the filter's name for it, Home's card and the event page's line. */
export const holiday = {
  name: (name: string) => `${name} break`,
  title: (name: string) => `In Hyderabad for ${name}?`,
  /** "Listed", never "on": the event page says to check that it is. */
  body: (events: number, days: string) => `${events === 1 ? "1 event" : `${events} events`} listed, ${days}.`,
  cardLabel: (title: string, body: string) => `${title} ${body} Shows them.`,
  /** We do not know which regular events pause for a holiday. `host`: the app has a way to reach the host. */
  during: (name: string, host: boolean) =>
    `This is during the ${name} break. ${host ? "Check with the host that it is on." : "Check the listing before you go."}`,
} as const;

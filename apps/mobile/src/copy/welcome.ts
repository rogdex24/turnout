export const welcome = {
  wordmark: "Turnout",
  /** What every card says about who is on the app. Plain about what is checked, and it does not use the word for a passed check. */
  trust: "Everyone signs in with a phone number.",
  skip: "Skip",
  next: "Next",
  start: "Get started",
  cards: [
    {
      headline: "Find something this weekend.\nGo on your own.",
      body: "Board games, run clubs, casual sport and workshops in Hyderabad, where people come alone.",
    },
    {
      headline: "Know what to expect.\nBefore you go.",
      body: "Hosts tell newcomers where to find them, what to bring and how the first time works.",
    },
    {
      headline: "Read the reviews.\nFrom people who went.",
      body: "They say if they felt welcome as a newcomer and if they would go again.",
    },
  ],
} as const;

import type { NewcomerFriendly } from "@turnout/contract/app/reviews";

/** Every user-facing string lives under src/copy. Reviews: the rollup, a review card, the event page's action and the form. */
export const review = {
  membersWords: "In members' words",
  rollup: {
    none: "No reviews yet",
    noneBody: "Members who go can review it after.",
    average: (rating: string) => `${rating} out of 5`,
    from: (count: number) => (count === 1 ? "from 1 person who went" : `from ${count} people who went`),
    newcomerShare: (yes: number, count: number) => `${yes} of ${count} said it was newcomer-friendly`,
    /** Every review comes from a member who said they went, so the score is their words, not ours. */
    welcoming: (welcomed: number, count: number) => `Newcomer-friendly, members say: ${welcomed} of ${count} who went felt welcome`,
  },
  card: {
    anonymous: "A member",
    stars: (rating: number) => `${rating} out of 5`,
    newcomer: { yes: "Newcomer-friendly", somewhat: "Somewhat newcomer-friendly", no: "Not newcomer-friendly" } satisfies Record<
      NewcomerFriendly,
      string
    >,
    welcomed: "Was welcomed",
    wouldReturn: "Would go again",
    hostReply: "Host replied",
    report: "Report",
    reportLabel: (name: string) => `Report ${name}'s review`,
    /** The subject of the email the Report action opens, so the grievance officer knows which review without asking. */
    reportSubject: (reviewId: string, eventId: string, eventTitle?: string) =>
      `Report review ${reviewId} on event ${eventId}${eventTitle ? `: ${eventTitle}` : ""}`,
  },
  action: {
    prompt: "Tell the next person going alone how it was",
    didYouGo: "Did you go?",
    iWent: "I went",
    iWentFailed: "We couldn't save that. Try again.",
    waitForEnd: "You can review it once it ends.",
    write: "Write a review",
    edit: "Edit your review",
  },
  form: {
    title: "Your review",
    back: "Back",
    loading: "Loading your review",
    rating: "How was it?",
    ratingLabel: (stars: number) => (stars === 1 ? "1 star" : `${stars} stars`),
    newcomerFriendly: "Was it newcomer-friendly?",
    newcomerOptions: { yes: "Yes", somewhat: "Somewhat", no: "No" } satisfies Record<NewcomerFriendly, string>,
    wasWelcomed: "Did someone welcome you?",
    wouldReturn: "Would you go again?",
    yes: "Yes",
    no: "No",
    body: "One line for the next person going alone",
    bodyHint: "Optional. First names only, please.",
    save: "Post review",
    saveEdit: "Save changes",
    posted: "Thanks. That helps the next person going alone.",
    missing: "Pick a rating and answer the three questions.",
    notAttended: "Say you went first, on the event page.",
    closed: "Reviews are closed for this one.",
    notEnded: "You can review it once it ends.",
    removed: "This review was taken down, so it can't be changed.",
    gone: "This event is gone.",
    goneBody: "It was taken down, so it can't be reviewed.",
    seeEvents: "See events",
    failed: "We couldn't post that. Try again.",
  },
} as const;

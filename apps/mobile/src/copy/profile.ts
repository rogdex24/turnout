/** The profile form: onboarding after sign-in, and Settings later. The guide asks for a first name only. */
export const profile = {
  title: "Your profile",
  lead: "Reviews you write show your first name. Nothing else about you is shown.",
  firstName: {
    label: "First name",
    errors: {
      required: "Enter your first name.",
      tooLong: "Use 40 letters or fewer.",
      rejected: "We couldn't use that name. Try another.",
    },
  },
  /** The same form as the last step of signing up, where the name goes on the invite. */
  invite: { title: "Make it yours", save: "That's me" },
  save: "Save",
  saved: "Saved",
  errors: {
    offline: "You're offline. Connect and save again.",
    server: "Something went wrong on our side. Try again in a moment.",
    rateLimited: "Too many tries. Wait a moment and save again.",
  },
} as const;

/** The profile form: onboarding after sign-in, and Settings later. */
export const profile = {
  title: "Your profile",
  lead: "Your first name and a photo for your account.",
  photo: {
    label: "Your photo",
    add: "Add a photo",
    change: "Change photo",
    hint: "A clear photo of your face.",
    uploading: (percent: number) => `Uploading your photo, ${percent}%`,
    ready: "Photo ready to save",
    picking: "Opening your photos",
    errors: {
      required: "Add a photo of your face to continue.",
      unreadable: "We couldn't read that picture. Choose a JPEG or PNG.",
      tooLarge: "That picture is too large. Choose another one.",
    },
  },
  firstName: {
    label: "First name",
    errors: {
      required: "Enter your first name.",
      tooLong: "Use 40 letters or fewer.",
      rejected: "We couldn't use that name. Try another.",
    },
  },
  gender: {
    label: "Gender",
    woman: "Woman",
    man: "Man",
    nonBinary: "Non-binary",
    errors: { required: "Choose one." },
  },
  save: "Save",
  saved: "Saved",
  errors: {
    offline: "You're offline. Connect and save again.",
    server: "Something went wrong on our side. Try again in a moment.",
    rateLimited: "Too many tries. Wait a moment and save again.",
  },
} as const;

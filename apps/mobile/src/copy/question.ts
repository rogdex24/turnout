/**
 * The two questions onboarding asks. Each one is optional, and the last line says what a no changes. Where the location screen comes
 * before the phone's own question, Apple allows one button on it, worded "Continue" and never "Allow" (Human Interface Guidelines,
 * Privacy). A title breaks where its lines do. `no` and `noteNotAsked` are for a phone that will not ask.
 */
export const question = {
  usage: {
    title: "Share how you\nuse Turnout?",
    body: "If you say yes, we get crash reports, the screens you open, what you look at, tap and search for, your area and phone model, and recordings of the screen with its text and pictures hidden. They go under your account number, never your name or phone number.",
    note: "Turnout works the same either way. You can change this on the You tab.",
    yes: "Share",
    no: "Not now",
  },
  location: {
    title: "See what's\nnear you",
    body: "Your location shows you events close by, and tells us which areas people use Turnout in. We read it only while the app is open, keep only the last place, rounded to about 100 metres, and hosts never see it.",
    note: "Your phone asks you next. If you say no, you can still pick an area by hand.",
    noteNotAsked: "If you say no, you can still pick an area by hand.",
    yes: "Continue",
    no: "Not now",
  },
} as const;

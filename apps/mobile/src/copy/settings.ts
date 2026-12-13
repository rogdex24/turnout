import { NOTICE_PARAGRAPHS } from "@turnout/contract/app/notice";
import { TERMS_SECTIONS } from "@turnout/contract/app/terms";

/** The pages behind the You tab that only show things: notifications, the notice, the terms and the grievance officer. */
export const settings = {
  notifications: {
    title: "Notifications",
    lead: "We only send notifications about your own account. Nothing else.",
    status: { label: "On this phone", granted: "On", denied: "Off", undetermined: "Not asked yet", failed: "Not set up yet" },
    hint: {
      granted: "You can turn them off in your phone's settings.",
      failed: "Your phone allows them, but we couldn't set this phone up to get them. We'll try again when you're back online.",
      denied: "Turn them on in your phone's settings to hear from us.",
      undetermined: "Turn them on here if you want them.",
    },
    ask: "Turn on notifications",
    openSettings: "Open phone settings",
  },
  privacy: {
    title: "Privacy notice",
    version: (version: string) => `Version ${version}`,
    paragraphs: NOTICE_PARAGRAPHS,
  },
  terms: {
    title: "Terms of use",
    version: (version: string) => `Version ${version}`,
    sections: TERMS_SECTIONS,
  },
  grievance: {
    title: "Grievance officer",
    lead: "Write or call to ask what we hold about you, to correct it, or to raise a complaint.",
    labels: { name: "Name", address: "Address", email: "Email", phone: "Phone" },
    emailAction: "Write an email",
    phoneAction: "Call",
    notSet: {
      title: "Details not set",
      body: "This build of Turnout has no grievance officer details yet. They are set on the server before release.",
    },
    loading: "Loading the grievance officer's details",
    failed: "We couldn't load the grievance officer's details.",
    /** The production build does not start while the server has no real details; this is its one sentence. */
    startFailed: "Turnout can't start until the grievance officer's details are set. Try again in a little while.",
  },
} as const;

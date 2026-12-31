import type { NoticeKind } from "@turnout/contract/app/notices";

/**
 * Every number the product rules and the rate limits turn on, in one place. Defaults match the plan (section 2);
 * a test or an operator can pass `tunables({ ... })` overrides. Pure data: no I/O.
 */

/** How long a rate rule counts for. `ist_day` is the Asia/Kolkata calendar day. */
export type RateWindow = { seconds: number } | "ist_day";

export interface RateRule {
  limit: number;
  window: RateWindow;
}

export interface Tunables {
  /** Cheapest ticket (INR) a show can have to be eligible for a group. */
  minPriceInr: number;
  /** A show is joinable until this many hours before it starts. */
  joinCutoffHours: number;
  /** Categories a group can be made for. */
  eligibleCategories: readonly string[];
  groupSize: { min: number; max: number /** After a locked group loses people. */; lockedMin: number };
  /** Cap per gender category in an open group, by group size. */
  genderCaps: Readonly<Record<number, number>>;
  /** The morning-after notice goes out at this hour (IST) the day after the show. */
  morningAfterHourIst: number;
  feedbackWindowHours: number;
  /** The stop rule: downvotes from this many different people at this many different shows stop a member being grouped. */
  stopRule: { voters: number; shows: number };
  thread: {
    /** A new message sends a notice only to a member who has not read the thread for this many minutes. */
    awayMinutes: number;
    /** A read does not write presence again within this many seconds of the last one; far below `awayMinutes`, so the notice rule is unchanged. */
    presenceWriteSeconds: number;
    /** At most one `thread_message` notice per plan in this many minutes. */
    noticeEveryMinutes: number;
  };
  report: {
    /** The operator reviews a report within this many hours of it being made. */
    dueHours: number;
    /** The operator is alerted again this many hours before a report is due, and every hour once it is overdue. */
    reAlertLeadHours: number;
    /** A closed report is deleted after this many days. */
    retentionDays: number;
    /** Open reports from this many different members suspend the account. Fewer only take the person out of the reporter's group. */
    suspendAfterReporters: number;
  };
  otp: {
    /** Digits in the code. */
    digits: number;
    expiresMinutes: number;
    /** The code that confirms deleting an account lives this long. */
    deleteCodeExpiresMinutes: number;
    maxAttempts: number;
    /** Wrong codes the store-review number may send in an IST day. Past this, its verifies are refused until the day ends, right code or not. */
    reviewerFailCapPerDay: number;
    /** After "I didn't request a code", this number gets no code for this many hours. */
    notRequestedBlockHours: number;
    /** Delivered sends per IST day across everyone. The `OTP_DAILY_CAP` env var overrides it. A failed send does not count. */
    dailyCap: number;
    /** Send attempts per IST day, failed or not, are capped at `dailyCap` times this, so failing sends cannot run up without end. */
    attemptCapFactor: number;
    /** A second request for the same number inside this many seconds gets the challenge already made (a lost answer retried). */
    resendCooldownSeconds: number;
    /** What one WhatsApp authentication message costs (INR, with GST), for the spend alerts. */
    priceInr: number;
    /** Monthly spend (INR) at which the operator is alerted. */
    spendAlertsInr: readonly number[];
  };
  session: {
    accessMinutes: number;
    refreshDays: number;
    /** Rotated and revoked rows stay this long so a reused token can be recognised. */
    revokedRetentionDays: number;
    /** A refresh token traded in this recently, whose replacement is still unused, is a retry and not a replay. */
    refreshGraceSeconds: number;
    /** A refresh chain ends this many days after the sign-in that started it, however often it was refreshed (ASVS 10.4.8). */
    chainMaxDays: number;
  };
  /** Minutes around a show's start, and hours around the lock, for each milestone. All counted from the show's start unless said. */
  plan: {
    /** The meet card goes live and co-members are revealed this many hours before the start (T-3h). */
    revealHoursBefore: number;
    /** The group meets this many minutes before the start. */
    meetMinutesBefore: number;
    /** The thread turns read-only this many hours after the start. */
    threadCloseHoursAfterStart: number;
    /** Messages are deleted, and can no longer be read or reported, this many days after the start (unless a report on the group is open). */
    messageRetentionDaysAfterStart: number;
    /** The "head over" notice goes out this many minutes before the start, and check-in opens then. */
    headOverMinutes: number;
    /** Check-in stays open this many minutes after the start. */
    checkInCloseMinutes: number;
    /** An unanswered rejected ticket file is deleted this many hours after the rejection. */
    rejectedTicketDeleteHours: number;
    /** Ticket files are deleted this many hours after the show starts, at the latest. */
    ticketDeleteHoursAfterStart: number;
    /** The operator is alerted when a pending handle belongs to a plan whose lock is this close. */
    handleAlertHours: number;
    /** Alert the operator about a missing cafe this many hours before the start (the second one, after the lock). */
    cafeAlertHoursBefore: number;
    /** The operator is alerted, hourly, while a ticket is pending and its plan's lock (where it ends as `late_review`) is this close. */
    ticketAlertHours: number;
  };
  ticker: {
    intervalSeconds: number;
    leaseSeconds: number;
    /** Expo push receipts are read this many minutes after the send. */
    receiptDelayMinutes: number;
    /** A push that got no ticket is tried again after this many seconds, doubling each time up to `pushRetryMaxSeconds`. */
    pushRetryBaseSeconds: number;
    pushRetryMaxSeconds: number;
    /** One network call of a pass (a push send, a receipt read, a file delete) is given up after this many seconds. */
    networkTimeoutSeconds: number;
    /** Health fails when no ticker pass has finished for this many seconds. */
    healthStaleSeconds: number;
  };
  /** One member's opens of one event, host, link or reel that count in an IST day. Hosts are shown opens, so nobody can add them up alone. */
  memberOpensPerTargetDay: number;
  /** Posts sent from the website that can wait for a person at one time. Past it no more are taken. */
  hostPostsWaiting: number;
  /** A saved event's reminder is written when the event starts within this many hours. */
  eventReminderHours: number;
  /** When members hear that an event they plan to go to moved or is called off (`eventChanges.ts`). */
  eventChange: {
    /** The new value has to hold this long first, so a slip or a source that flips between two values is not told. */
    settleMinutes: number;
    /** Once members were told, a further change of time or place waits until this long after. */
    againMinutes: number;
    /** A saved event's reminder waits for a change that is about to be told, but goes out by itself this long before the start. */
    reminderByMinutes: number;
  };
  /** The first names of members coming alone (with tell_host) reach the host's team from this many hours before the event. */
  hostNamesLeadHours: number;
  /** A notice older than this many minutes is listed but no longer pushed. */
  noticeStaleMinutes: Readonly<Record<NoticeKind, number>>;
  /** `notice` and `push_delivery` rows are deleted after this many days. */
  noticeRetentionDays: number;
  fileLinkMinutes: number;
  /** A profile photo with more pixels than this is refused before it is decoded. */
  photoMaxPixels: number;
  rate: {
    otpPerPhoneShort: RateRule;
    otpPerPhoneDay: RateRule;
    otpPerPhoneAllDay: RateRule;
    otpPerIpMinute: RateRule;
    otpPerIpDay: RateRule;
    verifyPerIpMinute: RateRule;
    verifyPerIpDay: RateRule;
    refreshPerIpMinute: RateRule;
    /** Every ticket upload counts, good or bad, taken before the body is read, so a flood of bad files costs almost nothing. */
    ticketAttemptPerMemberHour: RateRule;
    /** A device registers once when the app opens, so this only stops a loop. */
    deviceRegisterPerMemberHour: RateRule;
    ticketUploadPerPlanHour: RateRule;
    ticketUploadPerMemberDay: RateRule;
    reportPerDay: RateRule;
    messagesPerMinute: RateRule;
    planCreatePerDay: RateRule;
    handleSubmitPerDay: RateRule;
    photoUploadPerMemberDay: RateRule;
    /** Batches of views and searches (`POST /stats`). */
    statsPerMemberMinute: RateRule;
    searchesPerMemberDay: RateRule;
    /** "I went" on an event. */
    attendPerMemberDay: RateRule;
    /** `PUT` and `DELETE /me/location` together. */
    locationPerMemberHour: RateRule;
    /** Searches typed on the site's map (`POST /api/search-log`). */
    searchLogPerIpMinute: RateRule;
    searchLogPerIpDay: RateRule;
    /** Views of one page of the site, or taps on one `/go/` link, that count from one address. Past it both still work. */
    siteCountPerIpTargetDay: RateRule;
    /** Booking taps in the app that count from one member. Past it the app gets its usual answer. */
    clickPerMemberHour: RateRule;
    /** Posts read for a host on the website, from one address and from everyone. Reading takes work and stores nothing. */
    hostReadPerIpHour: RateRule;
    hostReadPerHour: RateRule;
    /** Posts hosts send from the website, from one address and from everyone. A person reads each one. */
    hostSendPerIpDay: RateRule;
    hostSendPerDay: RateRule;
  };
  review: {
    /** A review can be written or edited for this many days after the event ends. */
    windowDays: number;
    /** A timed event with no end time is taken to end this many hours after it starts. */
    assumedDurationHours: number;
    /** The review request goes out at this hour (IST) the morning after the event ends. */
    requestHourIst: number;
  };
}

export const DEFAULT_TUNABLES: Tunables = {
  minPriceInr: 499,
  joinCutoffHours: 24,
  eligibleCategories: ["comedy", "music", "theatre"],
  groupSize: { min: 4, max: 6, lockedMin: 3 },
  genderCaps: { 4: 3, 5: 3, 6: 4 },
  morningAfterHourIst: 10,
  feedbackWindowHours: 72,
  review: { windowDays: 14, assumedDurationHours: 3, requestHourIst: 10 },
  stopRule: { voters: 3, shows: 3 },
  thread: { awayMinutes: 10, presenceWriteSeconds: 30, noticeEveryMinutes: 5 },
  report: { dueHours: 24, reAlertLeadHours: 4, retentionDays: 365, suspendAfterReporters: 2 },
  otp: {
    digits: 6,
    expiresMinutes: 10,
    deleteCodeExpiresMinutes: 5,
    maxAttempts: 5,
    reviewerFailCapPerDay: 20,
    notRequestedBlockHours: 24,
    dailyCap: 200,
    attemptCapFactor: 5,
    // The app's resend button opens after 30 s, so its resend is past the cooldown and gets a new code.
    resendCooldownSeconds: 30,
    priceInr: 0.136,
    spendAlertsInr: [500, 1000, 1500],
  },
  session: { accessMinutes: 15, refreshDays: 30, revokedRetentionDays: 7, refreshGraceSeconds: 30, chainMaxDays: 90 },
  plan: {
    revealHoursBefore: 3,
    meetMinutesBefore: 60,
    threadCloseHoursAfterStart: 24,
    messageRetentionDaysAfterStart: 30,
    headOverMinutes: 90,
    checkInCloseMinutes: 60,
    rejectedTicketDeleteHours: 24,
    ticketDeleteHoursAfterStart: 24,
    handleAlertHours: 12,
    cafeAlertHoursBefore: 6,
    ticketAlertHours: 2,
  },
  ticker: {
    intervalSeconds: 30,
    leaseSeconds: 60,
    receiptDelayMinutes: 15,
    pushRetryBaseSeconds: 30,
    pushRetryMaxSeconds: 10 * 60,
    networkTimeoutSeconds: 20,
    healthStaleSeconds: 5 * 60,
  },
  memberOpensPerTargetDay: 20,
  hostPostsWaiting: 100,
  eventReminderHours: 24,
  eventChange: { settleMinutes: 5, againMinutes: 30, reminderByMinutes: 30 },
  hostNamesLeadHours: 24,
  noticeStaleMinutes: {
    ticket_approved: 6 * 60,
    ticket_rejected: 6 * 60,
    handle_rejected: 24 * 60,
    group_confirmed: 2 * 60,
    group_changed: 2 * 60,
    group_smaller: 2 * 60,
    group_called_off: 2 * 60,
    no_group: 6 * 60,
    meet_card_live: 60,
    head_over: 20,
    thread_message: 30,
    morning_after: 12 * 60,
    event_reminder: 6 * 60,
    new_date_from_followed: 24 * 60,
    review_request: 12 * 60,
    host_reply: 24 * 60,
    // Long enough for a phone that is off overnight.
    event_changed: 12 * 60,
    event_called_off: 12 * 60,
  },
  noticeRetentionDays: 30,
  fileLinkMinutes: 5,
  photoMaxPixels: 40_000_000,
  rate: {
    // Counted for one number from one address, so a stranger's requests use up none of the owner's. The third holds all addresses together.
    otpPerPhoneShort: { limit: 3, window: { seconds: 15 * 60 } },
    otpPerPhoneDay: { limit: 10, window: "ist_day" },
    otpPerPhoneAllDay: { limit: 20, window: "ist_day" },
    // One venue's Wi-Fi or a carrier's NAT puts many people behind one address, so the minute is wide. The day is at most a third of
    // `otp.dailyCap`, so one address cannot end sign-in for everyone.
    otpPerIpMinute: { limit: 30, window: { seconds: 60 } },
    otpPerIpDay: { limit: 60, window: "ist_day" },
    // Twice the request limits: someone who mistypes once sends two verifies for one code, and must not be refused for it.
    verifyPerIpMinute: { limit: 60, window: { seconds: 60 } },
    verifyPerIpDay: { limit: 120, window: "ist_day" },
    // An app refreshes about once in 15 minutes while open, so this lets hundreds of phones share one carrier address.
    refreshPerIpMinute: { limit: 60, window: { seconds: 60 } },
    ticketAttemptPerMemberHour: { limit: 60, window: { seconds: 60 * 60 } },
    deviceRegisterPerMemberHour: { limit: 20, window: { seconds: 60 * 60 } },
    ticketUploadPerPlanHour: { limit: 5, window: { seconds: 60 * 60 } },
    ticketUploadPerMemberDay: { limit: 20, window: "ist_day" },
    reportPerDay: { limit: 5, window: "ist_day" },
    messagesPerMinute: { limit: 30, window: { seconds: 60 } },
    planCreatePerDay: { limit: 10, window: "ist_day" },
    handleSubmitPerDay: { limit: 3, window: "ist_day" },
    photoUploadPerMemberDay: { limit: 10, window: "ist_day" },
    // The app sends a batch at most every 5 seconds, so this only stops a loop.
    statsPerMemberMinute: { limit: 60, window: { seconds: 60 } },
    // One search is sent again as the person types on, and each time counts. Its rows name nobody, so a loop has to stop here.
    searchesPerMemberDay: { limit: 500, window: "ist_day" },
    // Far more than a new member's evenings gone by. Past events stay listed, so without it a loop adds rows for as long as it runs.
    attendPerMemberDay: { limit: 200, window: "ist_day" },
    // The app sends one an hour.
    locationPerMemberHour: { limit: 60, window: { seconds: 60 * 60 } },
    // Wide for the same reason as the sign-in limits: many people share one address.
    searchLogPerIpMinute: { limit: 120, window: { seconds: 60 } },
    // A year of rows is kept, so an address that stays under the minute's limit has to stop as well.
    searchLogPerIpDay: { limit: 2000, window: "ist_day" },
    // Hosts are shown these numbers, so one address cannot make up a crowd. A shared address passes it only on a very popular event.
    siteCountPerIpTargetDay: { limit: 100, window: "ist_day" },
    clickPerMemberHour: { limit: 60, window: { seconds: 60 * 60 } },
    hostReadPerIpHour: { limit: 30, window: { seconds: 60 * 60 } },
    hostReadPerHour: { limit: 120, window: { seconds: 60 * 60 } },
    hostSendPerIpDay: { limit: 10, window: "ist_day" },
    hostSendPerDay: { limit: 60, window: "ist_day" },
  },
};

/** The defaults with some values replaced. Nested groups merge one level deep. */
export function tunables(overrides: DeepPartial<Tunables> = {}): Tunables {
  const base = DEFAULT_TUNABLES;
  return {
    ...base,
    ...(overrides as Partial<Tunables>),
    groupSize: { ...base.groupSize, ...overrides.groupSize },
    stopRule: { ...base.stopRule, ...overrides.stopRule },
    thread: { ...base.thread, ...overrides.thread },
    report: { ...base.report, ...overrides.report },
    otp: { ...base.otp, ...(overrides.otp as Partial<Tunables["otp"]>) },
    session: { ...base.session, ...overrides.session },
    plan: { ...base.plan, ...overrides.plan },
    ticker: { ...base.ticker, ...overrides.ticker },
    review: { ...base.review, ...overrides.review },
    eventChange: { ...base.eventChange, ...overrides.eventChange },
    noticeStaleMinutes: { ...base.noticeStaleMinutes, ...(overrides.noticeStaleMinutes as Partial<Tunables["noticeStaleMinutes"]>) },
    rate: { ...base.rate, ...(overrides.rate as Partial<Tunables["rate"]>) },
  };
}

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? (T[K] extends readonly unknown[] ? T[K] : DeepPartial<T[K]>) : T[K] };

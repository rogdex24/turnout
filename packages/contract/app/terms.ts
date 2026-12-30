/**
 * The terms of use, with the community guidelines for reviews. One text, three places: the app's Terms of use page (the You tab),
 * the site's `/terms` page and `docs/product/terms.md`, which `test/termsPage.test.ts` keeps in step. Change the text and the version
 * together. Unlike the privacy notice, a new version does not ask for a new agreement; the app and the site show the new text.
 */
export const TERMS_VERSION = "2026-12-30";

export interface TermsSection {
  readonly heading: string;
  readonly paragraphs: readonly string[];
}

/** Sections, in order. The grievance block is added from the host's settings where the terms are shown. */
export const TERMS_SECTIONS: readonly TermsSection[] = [
  {
    heading: "What Turnout is",
    paragraphs: [
      'Turnout is a guide to community events in Hyderabad that you can go to alone. In these terms, "we" means the operator who runs Turnout, and "you" means anyone who uses the app or the website. By signing in to the app you agree to these terms. Our privacy notice says what we do with your data.',
      "We list events that hosts run. We do not run the events, sell tickets or take payment for them. When you book, you book with the host or their ticketing page, on their terms. Event details come from public listings, from hosts and from our team. We try to keep them right, but times, prices and places can change, so check with the host before you go.",
    ],
  },
  {
    heading: "Who can use it",
    paragraphs: [
      "Turnout is for people aged 18 and over. Use your own phone number and your real first name, and keep one account for yourself. You are responsible for what happens on your account, so sign out of a phone you no longer use.",
    ],
  },
  {
    heading: "Going alone",
    paragraphs: [
      "You can say you are going alone to an event. The event then shows how many people are going alone through Turnout, as a number only, never names. If you also choose to tell the host, our team passes your first name to the host's team for that event, from 24 hours before it starts, so someone can greet you.",
      "Hosts decide how they run their events. We cannot promise that someone will greet you, who else will be there, or how an event will go, and we do not check the people who go to events or the hosts who run them. Use the judgement you would use for any event, and leave if you are not comfortable.",
    ],
  },
  {
    heading: "Reviews",
    paragraphs: [
      "After an event you said you went to, you can rate it and write a short review for the next person going alone. Your review, your rating and your first name are public on the event and on its host's page. The host can reply once.",
      "Your review stays yours. By posting it, you let us show it in the app, on the website and in our posts about the event or the host, for as long as it is up. You can edit it while the event is open for reviews, and it goes when you delete your account.",
    ],
  },
  {
    heading: "Community guidelines for reviews",
    paragraphs: [
      "Review only an event you went to, and say what happened to you. Reviews help a newcomer decide, so be honest and specific.",
      "We hide or remove a review that: is about something other than the event or the host; names, describes or rates another person who was there, other than the host; includes a phone number, an address, a handle, a link or other contact details; harasses, threatens or insults anyone, or attacks people for their religion, caste, gender, sexuality, disability, origin or language; is sexual, violent or about anything illegal; advertises or promotes something; or was written by the host or someone working for them, or in return for payment or a favour.",
      "We may also hide a review while we look into a report. We do not edit what you wrote: a review is shown as written, hidden or removed. If you break these guidelines again and again, we may suspend or close your account.",
    ],
  },
  {
    heading: "How to report a review or a listing",
    paragraphs: [
      "To report a review in the app, tap Report under it. Your email app opens a message to the grievance officer below, with the review and the event named in the subject. Say what is wrong and send it. To report a review you saw on the website, or a listing that is wrong or should not be on Turnout, write to the grievance officer below and say which event or host it is about and what is wrong. A host can write the same way to correct their listing or to ask us to take it down.",
      "We acknowledge a report within 24 hours and act on it within 15 days, sooner where the law sets a shorter time. We tell you what we did.",
    ],
  },
  {
    heading: "What you must not do",
    paragraphs: [
      "Do not use Turnout to break the law, to pretend to be someone else, to contact people who have not asked to hear from you, or to collect other people's data. Do not copy the listings in bulk by automated means, try to get around our limits or security, or interfere with the service.",
    ],
  },
  {
    heading: "Other people's content",
    paragraphs: [
      "Event posters, names and descriptions belong to their hosts. Reels are shown through Instagram's own embed and belong to the people who posted them. If you think something on Turnout uses your content without permission, write to the grievance officer and we will look at it.",
      "If you send us an event, you confirm that you run it or that the host asked you to, and you let us show its details. We may shorten it, decline it or take it down.",
    ],
  },
  {
    heading: "Ending your account",
    paragraphs: [
      "You can delete your account on the You tab at any time. We may suspend or close an account that breaks these terms, and we may block a phone number from signing up again after a serious breach. If we do, you can write to the grievance officer to ask why.",
    ],
  },
  {
    heading: "Our responsibility",
    paragraphs: [
      "Turnout is free and is provided as it is. We are not responsible for events that hosts run, for bookings or payments you make with a host, or for what other people do at an event. As far as the law allows, we are not liable for indirect loss. Nothing in these terms takes away a right you have under Indian law, including under the Consumer Protection Act, 2019.",
    ],
  },
  {
    heading: "Changes and the law",
    paragraphs: [
      "When we change these terms, we change the version above and say so in the app. These terms are governed by the laws of India, and the courts at Hyderabad, Telangana have jurisdiction.",
    ],
  },
  {
    heading: "Contact",
    paragraphs: ["For a question, a complaint or a report, write to the grievance officer."],
  },
];

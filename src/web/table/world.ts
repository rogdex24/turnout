/** The words of the table game: who is there, where they sit, what each one has, and what the table talks about at the end. No I/O. */

/** Four names from four of the city's languages at every table, two women and two men. */
export const NAMES: { women: string[]; men: string[] }[] = [
  { women: ["Lakshmi", "Sravani", "Swathi"], men: ["Srinivas", "Venkat", "Ramesh"] },
  { women: ["Ayesha", "Zoya", "Nusrat"], men: ["Farhan", "Imran", "Hamid"] },
  { women: ["Meera", "Pooja", "Kavita"], men: ["Dev", "Uday", "Jatin"] },
  { women: ["Christina", "Grace", "Olivia"], men: ["Thomas", "Edwin", "Benny"] },
];

export const SEATS: { name: string; at: string }[] = [
  { name: "window", at: "at the window" },
  { name: "counter", at: "at the counter" },
  { name: "sofa", at: "on the sofa" },
  { name: "door", at: "by the door" },
];

export interface Theme {
  day: string;
  scene: string;
  /** The word for one of the things in the hint, and the heading of all four in the shared list. */
  thing: string;
  list: string;
  /** More than four, so another table number brings other ones. */
  things: string[];
  did: string;
  didNot: string;
  ask: (at: string) => string;
}

/** One theme for each round. */
export const THEMES: [Theme, Theme, Theme] = [
  {
    day: "Thursday",
    scene: "Four regulars are at the cafe. Each has a seat and a drink of their own.",
    thing: "drink",
    list: "Drinks",
    things: ["Irani chai", "filter coffee", "lime soda", "lassi", "badam milk", "coconut water"],
    did: "had",
    didNot: "did not have",
    ask: (at) => `What did the person ${at} drink?`,
  },
  {
    day: "Friday",
    scene: "The four are back, and hungry. Each has a seat and a plate of their own.",
    thing: "plate",
    list: "Plates",
    things: ["Osmania biscuits", "mirchi bajji", "double ka meetha", "onion samosas", "masala dosa", "pesarattu"],
    did: "had",
    didNot: "did not have",
    ask: (at) => `What did the person ${at} eat?`,
  },
  {
    day: "Saturday",
    scene: "The four meet once more. Each has a seat, and each came a different way.",
    thing: "way to come",
    list: "Came",
    things: ["by metro", "by auto", "by bus", "on foot"],
    did: "came",
    didNot: "did not come",
    ask: (at) => `How did the person ${at} come?`,
  },
];

/** The three words of a table, one for each round. */
export const LINES: [string, string, string][] = [
  ["ONE", "MORE", "CHAIR"],
  ["STAY", "FOR", "CHAI"],
  ["COME", "BACK", "SATURDAY"],
  ["SAVE", "MY", "SEAT"],
  ["PASS", "THE", "BISCUITS"],
  ["SAME", "TABLE", "TOMORROW"],
  ["BRING", "ANOTHER", "FRIEND"],
  ["TELL", "ANOTHER", "STORY"],
  ["ROOM", "FOR", "DESSERT"],
  ["ORDER", "SOMETHING", "NEW"],
];

/** What each phone asks at the end. Easy to answer and easy to pass: nothing on money, family, love, faith, politics or work. */
export const QUESTIONS: string[] = [
  "What is the best thing you have eaten in this city?",
  "Which part of Hyderabad would you show a visitor first?",
  "What could you eat every day and never tire of?",
  "Which song do you always turn up?",
  "What small thing made you smile this week?",
  "What did you love doing when you were ten?",
  "Which film can you watch again and again?",
  "What is your perfect Sunday morning?",
  "What have you learnt from a video, and does it work?",
  "Which smell takes you straight back to a place?",
  "What would you like to be able to cook?",
  "Where do you go when it rains?",
  "What is the best trip you have ever taken?",
  "Which game did you play most as a child?",
  "What do you collect, or what did you once?",
  "Which word do you like in any language you know?",
  "What is a snack more people should know about?",
  "What was the last thing that made you laugh out loud?",
  "Which skill would you pick if you could have it tomorrow?",
  "What is one place in the city you still have not seen?",
  "Are you early or late, and what is your best excuse?",
  "Which book, show or podcast would you hand to this table?",
  "What tiny thing do you do better than most people?",
  "What would you order for everyone here?",
];

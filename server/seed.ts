/**
 * Generic sample data, so a fresh install has something to look at. Dates are offsets from
 * today, so the board always looks the same relative to the current day.
 */
import { addDays } from "../shared/board.js";
import type { Column } from "../shared/types.js";
import type { NewCard, Store } from "./store.js";

const TAGS = [
  { id: "launch", name: "Website launch", color: "#7aa2ff" },
  { id: "travel", name: "Travel", color: "#ffb547" },
  { id: "home", name: "Home", color: "#4fd1b8" },
  { id: "learn", name: "Learning", color: "#c3a6ff" },
];

type S = [string, number?];
interface Seed {
  id: string;
  g: string | string[];
  t: string;
  s?: string;
  /** Days from today; null for no date. */
  d: number | null;
  l: string;
  col: Column;
  who?: "agent";
  pin?: boolean;
  n?: string;
  sub?: S[];
  deps?: string[][];
  wait?: { text: string; in?: number };
}

const CARDS: Seed[] = [
  { id: "copy", g: "launch", t: "Write the landing page copy", s: "Landing copy", d: -1, l: "Content", col: "todo", pin: true, n: "Short and plain. One idea per section.", sub: [["Headline and subheading", 1], ["Features section"], ["Pricing section"], ["FAQ"]] },
  { id: "passport", g: "travel", t: "Renew the passport", s: "Passport", d: -1, l: "Documents", col: "todo", pin: true, n: "The current one expires in five months; most countries want six.", sub: [["Get photos taken", 1], ["Fill in the form"], ["Book an appointment"]] },
  { id: "domain", g: "launch", t: "Renew the domain", s: "Domain", d: -2, l: "Admin", col: "todo", n: "Auto-renew failed because the card on file expired." },
  { id: "design", g: "launch", t: "Finish the homepage design", s: "Homepage design", d: -1, l: "Design", col: "doing", sub: [["Hero", 1], ["Feature grid", 1], ["Footer"]] },
  { id: "meta", g: "launch", t: "Draft meta descriptions for every page", s: "Meta descriptions", d: -1, l: "SEO", who: "agent", col: "doing", n: "Drafts go in the content folder for review.", sub: [["Home", 1], ["Pricing"], ["About"]] },
  { id: "ch4", g: "learn", t: "Finish chapter 4 of the course book", s: "Chapter 4", d: 2, l: "Reading", col: "doing", sub: [["4.1 Overview", 1], ["4.2 Worked examples", 1], ["Exercises 1–10"]] },
  { id: "analytics", g: "launch", t: "Set up privacy-friendly analytics", s: "Analytics", d: 0, l: "Admin", col: "todo" },
  { id: "sam", g: "launch", t: "Ask Sam for a beta session", s: "Sam", d: 0, l: "Research", col: "todo", n: "Thirty minutes, screen share." },
  { id: "beta", g: "launch", t: "Get feedback from a beta user", s: "Beta feedback", d: 0, l: "Research", col: "todo", deps: [["sam", "priya"]], sub: [["Send the test link"], ["Collect notes"], ["Summarise"]] },
  { id: "metareview", g: "launch", t: "Review the meta descriptions", s: "Meta review", d: 0, l: "SEO", col: "todo", deps: [["meta"]], n: "Nothing goes live unread." },
  { id: "pricing", g: "launch", t: "Decide on pricing tiers", s: "Pricing", d: 1, l: "Decide", col: "todo", n: "Two tiers or three? Check what similar tools charge." },
  { id: "priya", g: "launch", t: "Ask Priya for a beta session", s: "Priya", d: 1, l: "Research", col: "todo" },
  { id: "internet", g: "home", t: "Pay the internet bill", d: 1, l: "Bills", col: "todo" },
  { id: "privacy", g: "launch", t: "Publish the privacy policy", s: "Privacy policy", d: 1, l: "Legal", who: "agent", col: "todo" },
  { id: "announce", g: "launch", t: "Write the launch announcement", s: "Announcement", d: 2, l: "Content", col: "todo", deps: [["copy"], ["metareview"], ["analytics"]], sub: [["Outline"], ["Draft"], ["Screenshots"], ["Schedule the post"]] },
  { id: "stay", g: "travel", t: "Shortlist places to stay", d: 3, l: "Planning", col: "todo" },
  { id: "backup", g: ["home", "launch"], t: "Back up the laptop to the external drive", d: 4, l: "Admin", col: "todo", n: "Before launch week, in case the machine dies." },
  { id: "launchdl", g: "launch", t: "Public launch", s: "Launch", d: 6, l: "Deadline", col: "todo", deps: [["announce"], ["privacy"], ["domain"]] },
  { id: "newsletters", g: "launch", t: "Pitch the launch to two newsletters", d: 7, l: "Outreach", col: "todo", deps: [["announce"]] },
  { id: "flights", g: "travel", t: "Book flights", s: "Flights", d: 9, l: "Booking", col: "todo", pin: true, deps: [["passport"], ["launchdl"]], n: "Fly after launch week." },
  { id: "tutorials", g: "learn", t: "Work through the tutorial series", d: 11, l: "Course", col: "todo", deps: [["ch4"]] },
  { id: "insurance", g: "travel", t: "Buy travel insurance", d: 12, l: "Booking", col: "todo", wait: { text: "a quote from the insurer", in: 3 } },
  { id: "outline", g: "learn", t: "Outline the conference talk", s: "Talk outline", d: 19, l: "Writing", col: "todo" },
  { id: "talk", g: "learn", t: "Submit the talk proposal", s: "Talk proposal", d: 30, l: "Deadline", col: "todo", deps: [["outline"]] },
  { id: "visa", g: "travel", t: "Visa appointment", s: "Visa", d: 37, l: "Deadline", col: "backlog", deps: [["passport"]] },
  { id: "roadmap", g: "launch", t: "Plan the v2 roadmap", d: null, l: "Planning", col: "backlog" },
  { id: "lamp", g: "home", t: "Fix the desk lamp", d: null, l: "Repair", col: "backlog", wait: { text: "the replacement switch to arrive" } },
  { id: "pandas", g: "learn", t: "Finish the pandas exercises", d: null, l: "Python", col: "backlog" },
  { id: "tax", g: "home", t: "File the tax return", s: "Tax return", d: 53, l: "Deadline", col: "backlog" },
  { id: "exam", g: "learn", t: "Course certificate exam", s: "Exam", d: 127, l: "Deadline", col: "backlog" },
  { id: "lease", g: "home", t: "Lease renewal", s: "Lease", d: 181, l: "Deadline", col: "backlog" },
];

/** Cards finished on each of the 13 days before today, oldest first, so the history strip has a shape. */
const HISTORY: Record<string, number[]> = {
  launch: [1, 0, 2, 1, 3, 0, 0, 2, 1, 2, 3, 1, 2],
  travel: [0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0],
  home: [0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1],
  learn: [1, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1],
};
const DONE_TITLES: Record<string, string[]> = {
  launch: ["Pick a hosting provider", "Choose the product name", "Set up the repository", "Sketch the homepage", "Write the feature list", "Collect competitor examples", "Pick a colour palette", "Draft the about page", "Set up the staging site", "Buy the domain", "Order the logo", "Fix the contact form", "Compress the images", "Write the 404 page", "Test on a phone", "Set up email forwarding", "List launch channels", "Draft the pricing page", "Proofread the home page"],
  travel: ["Choose travel dates", "Check passport expiry", "Compare train and flight times", "Ask about time off"],
  home: ["Reset the router password", "Replace the smoke alarm battery", "Cancel the old gym membership", "Clean out the fridge", "Book the boiler service"],
  learn: ["Finish chapter 3", "Set up the course environment", "Watch the intro lectures", "Read the style guide", "Do the warm-up exercises"],
};

/** Insert the sample tags and cards. `today` is YYYY-MM-DD. */
export function seed(store: Store, today: string) {
  const agent = { actor: "agent" as const, label: "sample data" };
  for (const t of TAGS) store.addTag(t);
  let rank = 0;
  for (const c of CARDS) {
    const input: NewCard = {
      id: c.id,
      title: c.t,
      short: c.s ?? null,
      notes: c.n ?? "",
      date: c.d === null ? null : addDays(today, c.d),
      column: c.col,
      tags: Array.isArray(c.g) ? c.g : [c.g],
      label: c.l,
      owner: c.who ?? "user",
      pinned: !!c.pin,
      steps: (c.sub ?? []).map(([title, done]) => ({ title, done: !!done })),
      dependsOn: c.deps ?? [],
      waitingOn: c.wait ? [{ text: c.wait.text, checkBack: c.wait.in == null ? null : addDays(today, c.wait.in) }] : [],
      rank: ++rank,
    };
    store.createCard(input, agent);
  }
  // past completions, spread over the afternoon of each day
  for (const [tag, counts] of Object.entries(HISTORY)) {
    let k = 0;
    counts.forEach((n, i) => {
      const day = addDays(today, i - 13);
      for (let j = 0; j < n; j++) {
        const title = DONE_TITLES[tag][k++ % DONE_TITLES[tag].length];
        const at = new Date(`${day}T${String(14 + j).padStart(2, "0")}:00:00`).toISOString();
        store.createCard(
          { title, tags: [tag], label: null, column: "done", date: day, doneAt: at, rank: ++rank },
          { actor: "user", label: "sample data" },
        );
      }
    });
  }
}

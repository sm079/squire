/** UI state: the board data from the server plus the view filters. */
import { BoardRules, byRank, dayKey, dayNum } from "../../shared/board.js";
import type { BoardData, Card, Tag } from "../../shared/types.js";

export type OwnerFilter = "all" | "user" | "agent";

/** The edit form's values, kept outside the DOM so the card can re-render while editing. */
export interface Draft {
  id: string;
  title: string;
  notes: string;
  date: string;
  tags: string[];
  label: string;
  deps: string[][];
  /** Text typed in the "waits on" card search. */
  q: string;
  waitText: string;
  waitDate: string;
  /** Waiting-on entries marked resolved, applied on save. */
  resolve: number[];
  /** Steps as edited: existing ones keep their id; new ones have none. */
  steps: { id: number | null; title: string; remove: boolean }[];
  newStep: string;
  /** When set, the card search adds an alternative to this dependency group. */
  orGroup: number | null;
}

export const S = {
  tags: [] as Tag[],
  tagById: new Map<string, Tag>(),
  cards: [] as Card[],
  rules: new BoardRules([], dayKey()),
  today: dayKey(),
  /** Selected tags; empty means everything. */
  sel: new Set<string>(),
  owner: "all" as OwnerFilter,
  q: "",
  expanded: new Set<string>(),
  /** Cards the agent added or changed that the user hasn't looked at yet. */
  fresh: new Set<string>(),
  /** The card being edited, if any. */
  draft: null as Draft | null,
  /** The new-card input at the top of To do is open. */
  composing: false,
  /** The new-tag input in the tag bar is open. */
  addingTag: false,
  /** The tag being renamed or recoloured. */
  tagDraft: null as { id: string; name: string; color: string } | null,
};

const SEL_KEY = "tracker.tags";

export function load(data: BoardData) {
  S.tags = data.tags;
  S.tagById = new Map(data.tags.map((t) => [t.id, t]));
  S.cards = data.cards;
  S.today = dayKey();
  S.rules = new BoardRules(S.cards, S.today);
  if (!S.sel.size) {
    try {
      const saved = JSON.parse(localStorage.getItem(SEL_KEY) ?? "[]") as string[];
      S.sel = new Set(saved.filter((t) => S.tagById.has(t)));
    } catch {
      /* ignore a bad saved value */
    }
  }
}

/** Call after changing cards locally: keeps priority order and the column rules current. */
export function changed() {
  S.cards.sort(byRank);
  S.rules = new BoardRules(S.cards, S.today);
}

/** Take the server's copy of a card without re-rendering. */
export function merge(c: Card) {
  const mine = S.rules.byId.get(c.id);
  if (mine) Object.assign(mine, c);
  else S.cards.push(c);
  changed();
}

export function setSel(next: Set<string>) {
  S.sel = next.size === S.tags.length ? new Set() : next;
  localStorage.setItem(SEL_KEY, JSON.stringify([...S.sel]));
}

/* ---------- derived ---------- */

export const card = (id: string) => S.rules.byId.get(id);
/** Short name for inline mentions. */
export const nm = (id: string) => {
  const c = card(id);
  return c ? (c.short ?? c.title) : id;
};
export const isDone = (c: Card) => c.column === "done";
/** More than one tag in view, so cards show which tag they belong to. */
export const multi = () => S.sel.size !== 1;
export const inScope = (c: Card) => S.sel.size === 0 || c.tags.some((t) => S.sel.has(t));
export const vis = (c: Card) =>
  inScope(c) &&
  (S.owner === "all" || c.owner === S.owner) &&
  (!S.q ||
    [c.title, c.notes, c.label ?? "", ...c.tags.map((t) => S.tagById.get(t)?.name ?? ""), ...c.steps.map((s) => s.title)]
      .join(" ")
      .toLowerCase()
      .includes(S.q));

/** Local day a card was finished on. */
export const doneDay = (c: Card) => (c.doneAt ? dayKey(new Date(c.doneAt)) : null);

export function todayStats() {
  const doneToday = S.cards.filter((c) => inScope(c) && isDone(c) && doneDay(c) === S.today).length;
  const due = S.cards.filter((c) => inScope(c) && !isDone(c) && !!c.date && dayNum(c.date) <= dayNum(S.today)).length;
  const goal = due + doneToday;
  return { doneToday, goal, p: goal ? doneToday / goal : 1 };
}

/** The last 14 days for the tags in view, today last. The streak counts back from today, or from yesterday if nothing is done yet today. */
export function history() {
  const t0 = dayNum(S.today);
  const counts = new Map<number, number>();
  for (const c of S.cards) {
    const d = isDone(c) && inScope(c) ? doneDay(c) : null;
    if (d) counts.set(dayNum(d), (counts.get(dayNum(d)) ?? 0) + 1);
  }
  const days = Array.from({ length: 14 }, (_, i) => {
    const n = t0 - 13 + i;
    return { n, count: counts.get(n) ?? 0, today: i === 13 };
  });
  let j = days.length - 1,
    streak = 0;
  if (!days[j].count) j--;
  while (j >= 0 && days[j].count) {
    streak++;
    j--;
  }
  // a streak longer than the strip keeps counting further back
  if (j < 0) for (let n = t0 - 14; counts.get(n); n--) streak++;
  return {
    days,
    streak,
    total: days.reduce((a, d) => a + d.count, 0),
    max: Math.max(3, ...days.map((d) => d.count)),
  };
}

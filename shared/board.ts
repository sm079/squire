/** Column rules and day arithmetic, shared by server and UI so both agree on where a card shows. */
import type { Card, Column, Shown } from "./types.js";

const pad2 = (n: number) => String(n).padStart(2, "0");

/** Local calendar day of a Date as YYYY-MM-DD. */
export const dayKey = (d: Date = new Date()): string =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** Whole days since the epoch for a YYYY-MM-DD key (timezone-free). */
export const dayNum = (key: string): number => {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 864e5;
};

export const keyOfDayNum = (n: number): string => {
  const d = new Date(n * 864e5);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
};

export const addDays = (key: string, n: number): string => keyOfDayNum(dayNum(key) + n);

/** Days from `today` until `key`; negative when it has passed. */
export const daysUntil = (key: string, today: string): number => dayNum(key) - dayNum(today);

export const isValidDay = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && keyOfDayNum(dayNum(s)) === s;

/**
 * A view over a set of cards for one day. Everything that decides where a card shows lives here.
 *
 *   done                               -> Done
 *   column is doing                    -> Doing   (the user chose to work on it)
 *   date has passed                    -> Overdue
 *   unmet dependency or open waitingOn -> Waiting
 *   otherwise                          -> its own column (To do or Backlog)
 */
export class BoardRules {
  readonly byId: Map<string, Card>;

  constructor(
    readonly cards: Card[],
    readonly today: string,
  ) {
    this.byId = new Map(cards.map((c) => [c.id, c]));
  }

  isDone = (c: Card) => c.column === "done";

  /** A group is met when any of its cards is done (or no longer exists). */
  groupMet = (g: string[]) =>
    g.some((id) => {
      const d = this.byId.get(id);
      return !d || this.isDone(d);
    });

  openGroups = (c: Card) => c.dependsOn.filter((g) => !this.groupMet(g));

  isBlocked = (c: Card) => this.openGroups(c).length > 0;

  isWaiting = (c: Card) => !this.isDone(c) && (this.isBlocked(c) || c.waitingOn.length > 0);

  /** Open cards that still wait on `id`. */
  dependents = (id: string) =>
    this.cards.filter((c) => !this.isDone(c) && this.openGroups(c).some((g) => g.includes(id)));

  isLate = (c: Card) => !this.isDone(c) && !!c.date && daysUntil(c.date, this.today) < 0;

  /** Due today or tomorrow. */
  isNear = (c: Card) => {
    if (this.isDone(c) || !c.date) return false;
    const n = daysUntil(c.date, this.today);
    return n >= 0 && n <= 1;
  };

  shownIn = (c: Card): Shown =>
    this.isDone(c)
      ? "done"
      : c.column === "doing"
        ? "doing"
        : this.isLate(c)
          ? "overdue"
          : this.isWaiting(c)
            ? "waiting"
            : c.column;

  /** Would the card show in `col` if its own column were `col`? */
  wouldShowIn = (c: Card, col: Column): boolean => this.shownIn({ ...c, column: col }) === col;

  /** The column a card goes back to when paused: where it was before it was started. */
  pauseColumn = (c: Card): Column =>
    c.column !== "doing" ? c.column : c.prevColumn === "backlog" ? "backlog" : "todo";

  /** Which own column a drop on `lane` gives the card, or null if the lane won't take it. */
  dropColumn = (c: Card, lane: Shown): Column | null => {
    if (lane === "done") return "done";
    if (lane === "overdue" || lane === "waiting") {
      // automatic columns only take a card by giving it back its own column
      const back = this.pauseColumn(c);
      return this.shownIn({ ...c, column: back }) === lane ? back : null;
    }
    return this.wouldShowIn(c, lane) ? lane : null;
  };

  /** One rule for every drop: a column accepts a card if the card would end up showing there. */
  accepts = (c: Card, lane: Shown): boolean => this.dropColumn(c, lane) !== null;
}

/** Cards in priority order (rank, then creation as a tiebreak). */
export const byRank = (a: Card, b: Card) => a.rank - b.rank || a.createdAt.localeCompare(b.createdAt);

/**
 * A rank that sorts between two neighbours (either may be missing). Ranks are global, so
 * only the neighbours in the target column matter; other columns' cards can sit anywhere.
 */
export function rankBetween(prev: number | null, next: number | null, fallback: number): number {
  if (prev != null && next != null) return (prev + next) / 2;
  if (prev != null) return prev + 1;
  if (next != null) return next - 1;
  return fallback;
}

/** Gaps this small risk losing order to float precision; the server renumbers when it sees one. */
export const RANK_EPSILON = 1e-9;

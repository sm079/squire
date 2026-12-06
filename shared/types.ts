/** Data shapes shared by the server, the UI and (later) the MCP server. */

/** The user's own placement of a card. Waiting is derived, never stored. */
export type Column = "doing" | "todo" | "backlog" | "done";
export const COLUMNS: readonly Column[] = ["doing", "todo", "backlog", "done"];

/** Where a card shows on the board, after the automatic rules are applied. */
export type Shown = "doing" | "todo" | "waiting" | "backlog" | "done";

export type Actor = "user" | "agent";

export interface Tag {
  id: string;
  name: string;
  color: string;
}

export interface Step {
  id: number;
  title: string;
  done: boolean;
}

/** Something outside the board the card waits on: a person, a reply, an event. */
export interface WaitingOn {
  id: number;
  text: string;
  /** Optional day to check back, YYYY-MM-DD. */
  checkBack: string | null;
}

export interface Source {
  actor: Actor;
  /** Project or repository the card came from. */
  project?: string;
  /** Conversation or session label. */
  label?: string;
  link?: string;
}

export interface Card {
  id: string;
  title: string;
  /** Optional short name used where the card is mentioned inline ("waiting on Passport"). */
  short: string | null;
  notes: string;
  /** Optional due day, YYYY-MM-DD. Drives late and countdown labels only. */
  date: string | null;
  column: Column;
  /** Column to return to when a done card is reopened. */
  prevColumn: Column | null;
  /** Order within a column; lower is more important. */
  rank: number;
  tags: string[];
  label: string | null;
  owner: Actor;
  steps: Step[];
  /** All groups must be met; a group is met when any one of its cards is done. */
  dependsOn: string[][];
  /** Open waiting-on entries. */
  waitingOn: WaitingOn[];
  pinned: boolean;
  source: Source | null;
  createdAt: string;
  updatedAt: string;
  doneAt: string | null;
}

export interface HistoryEvent {
  id: number;
  cardId: string;
  at: string;
  actor: Actor;
  kind: string;
  data: Record<string, unknown> | null;
  source: Source | null;
}

export interface BoardData {
  /** The server's local day, YYYY-MM-DD. The UI uses its own clock for display. */
  today: string;
  tags: Tag[];
  cards: Card[];
}

/** Tag colours, chosen to read on both themes. */
export const TAG_COLORS = ["#7aa2ff", "#ffb547", "#4fd1b8", "#c3a6ff", "#ff7eb6", "#8bd450", "#5ec8f2", "#f2a65e", "#e57373", "#b0bec5"];

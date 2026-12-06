/** Reads and writes cards. All validation for writes lives here so REST and MCP share it. */
import { randomBytes } from "node:crypto";
import { byRank, dayKey } from "../shared/board.js";
import type { Actor, BoardData, Card, Column, HistoryEvent, Source, Tag } from "../shared/types.js";
import { type DB, tx } from "./db.js";

type Row = Record<string, unknown>;
const json = <T>(s: unknown): T | null => (typeof s === "string" ? (JSON.parse(s) as T) : null);

export const newId = () => randomBytes(6).toString("base64url").replace(/[-_]/g, "x").slice(0, 8);

export interface NewCard {
  id?: string;
  title: string;
  short?: string | null;
  notes?: string;
  date?: string | null;
  column?: Column;
  tags?: string[];
  label?: string | null;
  owner?: Actor;
  pinned?: boolean;
  steps?: { title: string; done?: boolean }[];
  dependsOn?: string[][];
  waitingOn?: { text: string; checkBack?: string | null }[];
  doneAt?: string | null;
  /** Lower ranks first. Defaults to the bottom of the board. */
  rank?: number;
}

export class Store {
  constructor(
    readonly db: DB,
    private clock: () => Date = () => new Date(),
  ) {}

  now = () => this.clock().toISOString();
  today = () => dayKey(this.clock());

  /* ---------- reads ---------- */

  tags(): Tag[] {
    return this.db.prepare("SELECT id, name, color FROM tags ORDER BY pos, name").all() as unknown as Tag[];
  }

  cards(): Card[] {
    const rows = this.db.prepare("SELECT * FROM cards").all() as Row[];
    const tags = this.group(this.db.prepare("SELECT card_id, tag_id FROM card_tags ORDER BY pos").all() as Row[]);
    const steps = this.group(this.db.prepare("SELECT * FROM steps ORDER BY pos, id").all() as Row[]);
    const deps = this.group(this.db.prepare("SELECT * FROM dependencies ORDER BY grp").all() as Row[]);
    const waits = this.group(
      this.db.prepare("SELECT * FROM waiting_on WHERE resolved_at IS NULL ORDER BY id").all() as Row[],
    );
    return rows.map((r) => this.toCard(r, tags, steps, deps, waits)).sort(byRank);
  }

  card(id: string): Card | null {
    return this.cards().find((c) => c.id === id) ?? null;
  }

  history(cardId: string): HistoryEvent[] {
    const rows = this.db.prepare("SELECT * FROM events WHERE card_id = ? ORDER BY at, id").all(cardId) as Row[];
    return rows.map((r) => ({
      id: r.id as number,
      cardId: r.card_id as string,
      at: r.at as string,
      actor: r.actor as Actor,
      kind: r.kind as string,
      data: json(r.data),
      source: json(r.source),
    }));
  }

  board(): BoardData {
    return { today: this.today(), tags: this.tags(), cards: this.cards() };
  }

  private group(rows: Row[]): Map<string, Row[]> {
    const m = new Map<string, Row[]>();
    for (const r of rows) {
      const k = r.card_id as string;
      (m.get(k) ?? m.set(k, []).get(k)!).push(r);
    }
    return m;
  }

  private toCard(
    r: Row,
    tags: Map<string, Row[]>,
    steps: Map<string, Row[]>,
    deps: Map<string, Row[]>,
    waits: Map<string, Row[]>,
  ): Card {
    const id = r.id as string;
    const groups = new Map<number, string[]>();
    for (const d of deps.get(id) ?? []) {
      const g = d.grp as number;
      (groups.get(g) ?? groups.set(g, []).get(g)!).push(d.depends_on as string);
    }
    return {
      id,
      title: r.title as string,
      short: (r.short as string) ?? null,
      notes: r.notes as string,
      date: (r.date as string) ?? null,
      column: r.col as Column,
      prevColumn: (r.prev_col as Column) ?? null,
      rank: r.rank as number,
      tags: (tags.get(id) ?? []).map((t) => t.tag_id as string),
      label: (r.label as string) ?? null,
      owner: r.owner as Actor,
      steps: (steps.get(id) ?? []).map((s) => ({ id: s.id as number, title: s.title as string, done: !!s.done })),
      dependsOn: [...groups.values()],
      waitingOn: (waits.get(id) ?? []).map((w) => ({
        id: w.id as number,
        text: w.text as string,
        checkBack: (w.check_back as string) ?? null,
      })),
      pinned: !!r.pinned,
      source: json<Source>(r.source),
      createdAt: r.created_at as string,
      updatedAt: r.updated_at as string,
      doneAt: (r.done_at as string) ?? null,
    };
  }

  /* ---------- writes ---------- */

  addTag(t: Tag & { pos?: number }) {
    const pos = t.pos ?? ((this.db.prepare("SELECT MAX(pos) m FROM tags").get() as { m: number | null }).m ?? 0) + 1;
    this.db.prepare("INSERT INTO tags (id, name, color, pos) VALUES (?, ?, ?, ?)").run(t.id, t.name, t.color, pos);
  }

  createCard(input: NewCard, source: Source): Card {
    const id = input.id ?? newId();
    const at = this.now();
    const column = input.column ?? "todo";
    const rank =
      input.rank ?? ((this.db.prepare("SELECT MAX(rank) m FROM cards").get() as { m: number | null }).m ?? 0) + 1;
    tx(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO cards (id, title, short, notes, date, col, rank, label, owner, pinned, source, created_at, updated_at, done_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.title,
          input.short ?? null,
          input.notes ?? "",
          input.date ?? null,
          column,
          rank,
          input.label ?? null,
          input.owner ?? "user",
          input.pinned ? 1 : 0,
          JSON.stringify(source),
          at,
          at,
          column === "done" ? (input.doneAt ?? at) : null,
        );
      (input.tags ?? []).forEach((t, i) =>
        this.db.prepare("INSERT INTO card_tags (card_id, tag_id, pos) VALUES (?, ?, ?)").run(id, t, i),
      );
      (input.steps ?? []).forEach((s, i) =>
        this.db
          .prepare("INSERT INTO steps (card_id, pos, title, done) VALUES (?, ?, ?, ?)")
          .run(id, i, s.title, s.done ? 1 : 0),
      );
      (input.dependsOn ?? []).forEach((g, gi) =>
        g.forEach((d) =>
          this.db.prepare("INSERT INTO dependencies (card_id, grp, depends_on) VALUES (?, ?, ?)").run(id, gi, d),
        ),
      );
      for (const w of input.waitingOn ?? [])
        this.db
          .prepare("INSERT INTO waiting_on (card_id, text, check_back, created_at) VALUES (?, ?, ?, ?)")
          .run(id, w.text, w.checkBack ?? null, at);
      this.log(id, source.actor, "created", null, source, at);
      if (column === "done") this.log(id, source.actor, "completed", null, source, input.doneAt ?? at);
    });
    return this.card(id)!;
  }

  log(cardId: string, actor: Actor, kind: string, data: Record<string, unknown> | null, source: Source | null, at = this.now()) {
    this.db
      .prepare("INSERT INTO events (card_id, at, actor, kind, data, source) VALUES (?, ?, ?, ?, ?, ?)")
      .run(cardId, at, actor, kind, data ? JSON.stringify(data) : null, source ? JSON.stringify(source) : null);
  }

  isEmpty() {
    return (this.db.prepare("SELECT COUNT(*) n FROM cards").get() as { n: number }).n === 0;
  }

  /** Remove everything (used by the seed script's --reset). */
  wipe() {
    this.db.exec("DELETE FROM events; DELETE FROM waiting_on; DELETE FROM dependencies; DELETE FROM steps; DELETE FROM card_tags; DELETE FROM cards; DELETE FROM tags;");
  }
}

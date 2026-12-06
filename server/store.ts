/** Reads and writes cards. All validation for writes lives here so REST and MCP share it. */
import { randomBytes } from "node:crypto";
import { RANK_EPSILON, byRank, dayKey, isValidDay, rankBetween } from "../shared/board.js";
import { COLUMNS, TAG_COLORS, type Actor, type BoardData, type Card, type Column, type HistoryEvent, type Source, type Tag } from "../shared/types.js";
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

export interface CardPatch {
  title?: string;
  short?: string | null;
  notes?: string;
  date?: string | null;
  label?: string | null;
  owner?: Actor;
  tags?: string[];
  pinned?: boolean;
}

export interface MoveInput {
  column?: Column;
  rank?: number;
  /** Id of the card that should end up just above this one. */
  after?: string | null;
  /** Id of the card that should end up just below this one. */
  before?: string | null;
}

/** An error with an HTTP status, raised for bad input. */
export class HttpError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

function text(v: unknown, name: string, max: number): string {
  if (typeof v !== "string" || !v.trim()) throw new HttpError(400, `${name} must be non-empty text.`);
  if (v.length > max) throw new HttpError(400, `${name} is longer than ${max} characters.`);
  return v.trim();
}
const optText = (v: unknown, name: string, max: number) => (v === null || v === "" ? null : text(v, name, max));

/** Check a patch's values; unknown keys are refused so typos don't fail silently. */
export function validatePatch(patch: unknown, store: Store): CardPatch {
  if (!patch || typeof patch !== "object") throw new HttpError(400, "Expected a JSON object.");
  const p = patch as Record<string, unknown>;
  const known = ["title", "short", "notes", "date", "label", "owner", "tags", "pinned"];
  const bad = Object.keys(p).filter((k) => !known.includes(k));
  if (bad.length) throw new HttpError(400, `Unknown field${bad.length > 1 ? "s" : ""}: ${bad.join(", ")}. Editable: ${known.join(", ")}.`);
  const out: CardPatch = {};
  if ("title" in p) out.title = text(p.title, "title", 200);
  if ("short" in p) out.short = optText(p.short, "short", 40);
  if ("notes" in p) {
    if (typeof p.notes !== "string" || p.notes.length > 20000) throw new HttpError(400, "notes must be text.");
    out.notes = p.notes;
  }
  if ("date" in p) {
    if (p.date !== null && p.date !== "" && !isValidDay(p.date)) throw new HttpError(400, "date must be a day, YYYY-MM-DD, or null.");
    out.date = (p.date as string) || null;
  }
  if ("label" in p) out.label = optText(p.label, "label", 40);
  if ("owner" in p) {
    if (p.owner !== "user" && p.owner !== "agent") throw new HttpError(400, 'owner must be "user" or "agent".');
    out.owner = p.owner;
  }
  if ("tags" in p) {
    const known = new Set(store.tags().map((t) => t.id));
    if (!Array.isArray(p.tags) || !p.tags.every((t) => typeof t === "string" && known.has(t)))
      throw new HttpError(400, `tags must be a list of tag ids: ${[...known].join(", ")}.`);
    out.tags = [...new Set(p.tags as string[])];
  }
  if ("pinned" in p) {
    if (typeof p.pinned !== "boolean") throw new HttpError(400, "pinned must be true or false.");
    out.pinned = p.pinned;
  }
  return out;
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
    const rows = this.db.prepare("SELECT * FROM cards WHERE deleted_at IS NULL").all() as Row[];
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

  /** Create a tag from a name; the id is derived from it, the colour picked from a palette. */
  createTag(input: { name?: unknown; color?: unknown }): Tag {
    const name = text(input.name, "name", 40);
    const existing = this.tags();
    if (existing.some((t) => t.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, `There is already a tag called "${name}".`);
    const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "tag";
    let id = base;
    for (let n = 2; existing.some((t) => t.id === id); n++) id = `${base}-${n}`;
    let color: string;
    if (input.color !== undefined) {
      if (typeof input.color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(input.color)) throw new HttpError(400, "color must look like #7aa2ff.");
      color = input.color;
    } else {
      const used = new Set(existing.map((t) => t.color.toLowerCase()));
      color = TAG_COLORS.find((c) => !used.has(c)) ?? TAG_COLORS[existing.length % TAG_COLORS.length];
    }
    this.addTag({ id, name, color });
    return { id, name, color };
  }

  /** Rename or recolour a tag. */
  updateTag(id: string, input: { name?: unknown; color?: unknown }): Tag {
    const t = this.tags().find((x) => x.id === id);
    if (!t) throw new HttpError(404, `No tag with id "${id}".`);
    const name = input.name === undefined ? t.name : text(input.name, "name", 40);
    if (this.tags().some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, `There is already a tag called "${name}".`);
    if (input.color !== undefined && (typeof input.color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(input.color))) throw new HttpError(400, "color must look like #7aa2ff.");
    const color = (input.color as string | undefined) ?? t.color;
    this.db.prepare("UPDATE tags SET name = ?, color = ? WHERE id = ?").run(name, color, id);
    return { id, name, color };
  }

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

  /* ---------- card actions ---------- */

  private must(id: string): Card {
    const c = this.card(id);
    if (!c) throw new HttpError(404, `No card with id "${id}".`);
    return c;
  }

  private touch(id: string, at = this.now()) {
    this.db.prepare("UPDATE cards SET updated_at = ? WHERE id = ?").run(at, id);
  }

  /** Change a card's fields. Only the keys present in `patch` change. */
  update(id: string, patch: CardPatch, source: Source): Card {
    const before = this.must(id);
    const p = validatePatch(patch, this);
    const changed: Record<string, unknown> = {};
    tx(this.db, () => {
      const cols: [keyof CardPatch, string, (v: never) => unknown][] = [
        ["title", "title", (v: string) => v],
        ["short", "short", (v: string | null) => v],
        ["notes", "notes", (v: string) => v],
        ["date", "date", (v: string | null) => v],
        ["label", "label", (v: string | null) => v],
        ["owner", "owner", (v: Actor) => v],
        ["pinned", "pinned", (v: boolean) => (v ? 1 : 0)],
      ];
      for (const [key, col, conv] of cols) {
        if (!(key in p) || p[key] === before[key as keyof Card]) continue;
        this.db.prepare(`UPDATE cards SET ${col} = ? WHERE id = ?`).run(conv(p[key] as never) as never, id);
        changed[key] = { from: before[key as keyof Card], to: p[key] };
      }
      if (p.tags && p.tags.join() !== before.tags.join()) {
        this.db.prepare("DELETE FROM card_tags WHERE card_id = ?").run(id);
        p.tags.forEach((t, i) => this.db.prepare("INSERT INTO card_tags (card_id, tag_id, pos) VALUES (?, ?, ?)").run(id, t, i));
        changed.tags = { from: before.tags, to: p.tags };
      }
      if (Object.keys(changed).length) {
        this.touch(id);
        const kind = Object.keys(changed).length === 1 && "pinned" in changed ? (p.pinned ? "pinned" : "unpinned") : "edited";
        this.log(id, source.actor, kind, changed, source);
      }
    });
    return this.card(id)!;
  }

  /**
   * Move a card: to another column, and/or to a new place in priority order. Give `rank`
   * directly, or `after` / `before` (ids of the neighbours in the target column).
   * Moving to done completes it; moving a done card elsewhere reopens it.
   */
  move(id: string, m: MoveInput, source: Source): { card: Card; renumbered: boolean } {
    const c = this.must(id);
    const column = m.column ?? c.column;
    if (!COLUMNS.includes(column)) throw new HttpError(400, `column must be one of ${COLUMNS.join(", ")}.`);
    let rank = c.rank;
    if (typeof m.rank === "number" && Number.isFinite(m.rank)) rank = m.rank;
    else if (m.after !== undefined || m.before !== undefined) {
      const prev = m.after ? this.must(m.after).rank : null;
      const next = m.before ? this.must(m.before).rank : null;
      rank = rankBetween(prev, next, c.rank);
    }
    if (column === "done" && c.column !== "done") {
      this.complete(id, source);
    } else if (column !== "done" && c.column === "done") {
      this.reopen(id, source, column);
    } else if (column !== c.column) {
      tx(this.db, () => {
        // remember where a started card came from, so pausing can put it back there
        if (column === "doing") this.db.prepare("UPDATE cards SET col = ?, prev_col = ? WHERE id = ?").run(column, c.column, id);
        else this.db.prepare("UPDATE cards SET col = ? WHERE id = ?").run(column, id);
        this.touch(id);
        const kind = column === "doing" ? "started" : c.column === "doing" ? "paused" : "moved";
        this.log(id, source.actor, kind, { from: c.column, to: column }, source);
      });
    }
    let renumbered = false;
    if (rank !== c.rank) {
      this.db.prepare("UPDATE cards SET rank = ? WHERE id = ?").run(rank, id);
      if (column === c.column) this.log(id, source.actor, "reordered", null, source);
      renumbered = this.renumberIfCrowded();
    }
    return { card: this.card(id)!, renumbered };
  }

  /** Mark done. `doneAt` lets an undo of a reopen put the original completion time back. */
  complete(id: string, source: Source, doneAt?: string): Card {
    const c = this.must(id);
    if (c.column === "done") return c;
    const at = this.now();
    const when = doneAt && !Number.isNaN(Date.parse(doneAt)) ? new Date(doneAt).toISOString() : at;
    tx(this.db, () => {
      this.db.prepare("UPDATE cards SET col = 'done', prev_col = ?, done_at = ?, updated_at = ? WHERE id = ?").run(c.column, when, at, id);
      this.log(id, source.actor, "completed", { from: c.column }, source, at);
    });
    return this.card(id)!;
  }

  /** Put a done card back, by default where it was before. */
  reopen(id: string, source: Source, column?: Column): Card {
    const c = this.must(id);
    if (c.column !== "done") return c;
    const to = column && column !== "done" ? column : c.prevColumn && c.prevColumn !== "done" ? c.prevColumn : "todo";
    tx(this.db, () => {
      this.db.prepare("UPDATE cards SET col = ?, done_at = NULL, updated_at = ? WHERE id = ?").run(to, this.now(), id);
      this.log(id, source.actor, "reopened", { to }, source);
    });
    return this.card(id)!;
  }

  addStep(id: string, title: unknown, source: Source): Card {
    this.must(id);
    const t = text(title, "title", 200);
    const { m } = this.db.prepare("SELECT MAX(pos) m FROM steps WHERE card_id = ?").get(id) as { m: number | null };
    tx(this.db, () => {
      this.db.prepare("INSERT INTO steps (card_id, pos, title) VALUES (?, ?, ?)").run(id, (m ?? -1) + 1, t);
      this.touch(id);
      this.log(id, source.actor, "step-added", { title: t }, source);
    });
    return this.card(id)!;
  }

  setStep(id: string, stepId: number, patch: { done?: unknown; title?: unknown }, source: Source): Card {
    const c = this.must(id);
    const s = c.steps.find((x) => x.id === stepId);
    if (!s) throw new HttpError(404, `Card "${id}" has no step ${stepId}.`);
    tx(this.db, () => {
      if (patch.title !== undefined) {
        const t = text(patch.title, "title", 200);
        this.db.prepare("UPDATE steps SET title = ? WHERE id = ?").run(t, stepId);
        this.log(id, source.actor, "step-edited", { step: stepId, from: s.title, to: t }, source);
      }
      if (patch.done !== undefined && !!patch.done !== s.done) {
        this.db.prepare("UPDATE steps SET done = ? WHERE id = ?").run(patch.done ? 1 : 0, stepId);
        this.log(id, source.actor, patch.done ? "step-done" : "step-undone", { step: stepId, title: s.title }, source);
      }
      this.touch(id);
    });
    return this.card(id)!;
  }

  removeStep(id: string, stepId: number, source: Source): Card {
    const c = this.must(id);
    const s = c.steps.find((x) => x.id === stepId);
    if (!s) throw new HttpError(404, `Card "${id}" has no step ${stepId}.`);
    tx(this.db, () => {
      this.db.prepare("DELETE FROM steps WHERE id = ?").run(stepId);
      this.touch(id);
      this.log(id, source.actor, "step-removed", { title: s.title }, source);
    });
    return this.card(id)!;
  }

  /** Replace a card's dependencies. Each group is a list of alternatives. */
  setDependencies(id: string, groups: unknown, source: Source): Card {
    const c = this.must(id);
    if (!Array.isArray(groups) || !groups.every((g) => Array.isArray(g) && g.length && g.every((x) => typeof x === "string")))
      throw new HttpError(400, "dependsOn must be a list of non-empty lists of card ids.");
    const gs = (groups as string[][]).map((g) => [...new Set(g)]);
    for (const d of gs.flat()) {
      if (d === id) throw new HttpError(400, "A card cannot depend on itself.");
      this.must(d);
    }
    // refuse cycles: nothing this card depends on may (transitively) depend on it
    const all = new Map(this.cards().map((x) => [x.id, x]));
    const reaches = (from: string, seen = new Set<string>()): boolean => {
      if (from === id) return true;
      if (seen.has(from)) return false;
      seen.add(from);
      return (all.get(from)?.dependsOn.flat() ?? []).some((n) => reaches(n, seen));
    };
    const loop = gs.flat().find((d) => reaches(d));
    if (loop) throw new HttpError(400, `That would make a loop: "${loop}" already waits on this card.`);
    tx(this.db, () => {
      this.db.prepare("DELETE FROM dependencies WHERE card_id = ?").run(id);
      gs.forEach((g, gi) => g.forEach((d) => this.db.prepare("INSERT INTO dependencies (card_id, grp, depends_on) VALUES (?, ?, ?)").run(id, gi, d)));
      this.touch(id);
      this.log(id, source.actor, "dependencies-set", { from: c.dependsOn, to: gs }, source);
    });
    return this.card(id)!;
  }

  addWaitingOn(id: string, input: { text?: unknown; checkBack?: unknown }, source: Source): Card {
    this.must(id);
    const t = text(input.text, "text", 200);
    const cb = input.checkBack == null || input.checkBack === "" ? null : input.checkBack;
    if (cb !== null && !isValidDay(cb)) throw new HttpError(400, "checkBack must be a day, YYYY-MM-DD.");
    tx(this.db, () => {
      this.db.prepare("INSERT INTO waiting_on (card_id, text, check_back, created_at) VALUES (?, ?, ?, ?)").run(id, t, cb, this.now());
      this.touch(id);
      this.log(id, source.actor, "waiting-on", { text: t, checkBack: cb }, source);
    });
    return this.card(id)!;
  }

  /** Resolve one waiting-on entry, or all of them when `waitId` is omitted. */
  resolveWaitingOn(id: string, waitId: number | undefined, source: Source): Card {
    const c = this.must(id);
    const ws = waitId === undefined ? c.waitingOn : c.waitingOn.filter((w) => w.id === waitId);
    if (waitId !== undefined && !ws.length) throw new HttpError(404, `Card "${id}" has no open waiting-on entry ${waitId}.`);
    tx(this.db, () => {
      for (const w of ws) {
        this.db.prepare("UPDATE waiting_on SET resolved_at = ? WHERE id = ?").run(this.now(), w.id);
        this.log(id, source.actor, "waiting-resolved", { text: w.text }, source);
      }
      this.touch(id);
    });
    return this.card(id)!;
  }

  /** Hide a card. It stays in the database (with its history) and can be restored. */
  deleteCard(id: string, source: Source): Card {
    const c = this.must(id);
    tx(this.db, () => {
      this.db.prepare("UPDATE cards SET deleted_at = ? WHERE id = ?").run(this.now(), id);
      this.log(id, source.actor, "deleted", null, source);
    });
    return c;
  }

  restoreCard(id: string, source: Source): Card {
    const row = this.db.prepare("SELECT deleted_at FROM cards WHERE id = ?").get(id) as { deleted_at: string | null } | undefined;
    if (!row) throw new HttpError(404, `No card with id "${id}".`);
    if (row.deleted_at) {
      tx(this.db, () => {
        this.db.prepare("UPDATE cards SET deleted_at = NULL, updated_at = ? WHERE id = ?").run(this.now(), id);
        this.log(id, source.actor, "restored", null, source);
      });
    }
    return this.card(id)!;
  }

  /** Append to the notes, keeping what is there. */
  addNote(id: string, note: unknown, source: Source): Card {
    const c = this.must(id);
    const t = text(note, "note", 5000);
    return this.update(id, { notes: c.notes ? `${c.notes}\n\n${t}` : t }, source);
  }

  /** Spread ranks out again when two neighbours have got too close for floats. */
  private renumberIfCrowded(): boolean {
    const ranks = (this.db.prepare("SELECT rank FROM cards ORDER BY rank").all() as { rank: number }[]).map((r) => r.rank);
    if (!ranks.some((r, i) => i > 0 && r - ranks[i - 1] < RANK_EPSILON)) return false;
    const ids = this.cards().map((c) => c.id);
    tx(this.db, () => ids.forEach((cid, i) => this.db.prepare("UPDATE cards SET rank = ? WHERE id = ?").run(i + 1, cid)));
    return true;
  }

  isEmpty() {
    return (this.db.prepare("SELECT COUNT(*) n FROM cards").get() as { n: number }).n === 0;
  }

  /** Remove everything (used by the seed script's --reset). */
  wipe() {
    this.db.exec("DELETE FROM events; DELETE FROM waiting_on; DELETE FROM dependencies; DELETE FROM steps; DELETE FROM card_tags; DELETE FROM cards; DELETE FROM tags;");
  }
}

/** Check the body of a create request. */
export function validateNew(body: unknown, store: Store): NewCard {
  if (!body || typeof body !== "object") throw new HttpError(400, "Expected a JSON object.");
  const b = { ...(body as Record<string, unknown>) };
  const extra: Partial<NewCard> = {};
  if ("column" in b) {
    if (!COLUMNS.includes(b.column as Column)) throw new HttpError(400, `column must be one of ${COLUMNS.join(", ")}.`);
    extra.column = b.column as Column;
    delete b.column;
  }
  if ("steps" in b) {
    if (!Array.isArray(b.steps)) throw new HttpError(400, "steps must be a list of titles.");
    extra.steps = b.steps.map((s) => (typeof s === "string" ? { title: text(s, "step", 200) } : { title: text((s as { title?: unknown })?.title, "step", 200), done: !!(s as { done?: unknown }).done }));
    delete b.steps;
  }
  if ("dependsOn" in b) {
    const g = b.dependsOn;
    if (!Array.isArray(g) || !g.every((x) => Array.isArray(x) && x.length && x.every((y) => typeof y === "string" && store.card(y))))
      throw new HttpError(400, "dependsOn must be a list of non-empty lists of existing card ids.");
    extra.dependsOn = g as string[][];
    delete b.dependsOn;
  }
  if ("waitingOn" in b) {
    const w = b.waitingOn;
    const list = typeof w === "string" ? [{ text: w }] : w;
    if (!Array.isArray(list)) throw new HttpError(400, "waitingOn must be text or a list of { text, checkBack }.");
    extra.waitingOn = list.map((x) => {
      const o = (typeof x === "string" ? { text: x } : x) as { text?: unknown; checkBack?: unknown };
      if (o.checkBack != null && !isValidDay(o.checkBack)) throw new HttpError(400, "checkBack must be a day, YYYY-MM-DD.");
      return { text: text(o.text, "waitingOn text", 200), checkBack: (o.checkBack as string) ?? null };
    });
    delete b.waitingOn;
  }
  if ("rank" in b) {
    if (typeof b.rank !== "number" || !Number.isFinite(b.rank)) throw new HttpError(400, "rank must be a number.");
    extra.rank = b.rank;
    delete b.rank;
  }
  if (!("title" in b)) throw new HttpError(400, "title is required.");
  return { ...validatePatch(b, store), ...extra } as NewCard;
}

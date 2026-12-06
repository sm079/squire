/** HTTP API. The UI and the MCP server both go through here, so all validation lives in the store. */
import { EventEmitter } from "node:events";
import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import { BoardRules } from "../shared/board.js";
import type { Actor, Card, Source } from "../shared/types.js";
import { HttpError, type Store, validateNew } from "./store.js";

/**
 * Who is writing: the X-Actor header ("user" or "agent", default "user"), plus an optional
 * `source` object in the body ({ project, label, link }).
 */
function sourceOf(c: Context, body: Record<string, unknown>): Source {
  const actor: Actor = c.req.header("x-actor") === "agent" ? "agent" : "user";
  const s = body.source && typeof body.source === "object" ? (body.source as Record<string, unknown>) : {};
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : undefined);
  return { actor, project: str(s.project), label: str(s.label), link: str(s.link) };
}

async function bodyOf(c: Context): Promise<Record<string, unknown>> {
  const t = await c.req.text();
  if (!t) return {};
  try {
    const v = JSON.parse(t);
    if (v && typeof v === "object" && !Array.isArray(v)) return v;
  } catch {
    /* fall through */
  }
  throw new HttpError(400, "Expected a JSON object body.");
}

/** A change, as sent to open boards. `client` lets a board ignore its own writes. */
export interface ChangeEvent {
  kind: "card" | "reload";
  card?: Card;
  actor: Actor;
  client?: string;
}

export function createApp(store: Store) {
  const app = new Hono().basePath("/api");
  const bus = new EventEmitter();
  bus.setMaxListeners(0);
  const announce = (c: Context, e: Omit<ChangeEvent, "client">) =>
    bus.emit("change", { ...e, client: c.req.header("x-client") } satisfies ChangeEvent);
  const withShown = (card: Card) => {
    const rules = new BoardRules(store.cards(), store.today());
    return { ...card, shownIn: rules.shownIn(card), late: rules.isLate(card) };
  };
  /** Run a write and answer with the changed card. */
  const write = (fn: (id: string, body: Record<string, unknown>, src: Source, c: Context) => Card) => async (c: Context) => {
    const body = await bodyOf(c);
    const { source: _, ...rest } = body;
    const src = sourceOf(c, body);
    const card = fn(c.req.param("id") ?? "", rest, src, c);
    announce(c, { kind: "card", card, actor: src.actor });
    return c.json(withShown(card));
  };

  app.get("/health", (c) => c.json({ ok: true }));

  /** Server-sent events: one "change" event per write, plus a ping every 25 s. */
  app.get("/events", (c) =>
    streamSSE(c, async (stream) => {
      const send = (e: ChangeEvent) => void stream.writeSSE({ event: "change", data: JSON.stringify(e) });
      bus.on("change", send);
      stream.onAbort(() => {
        bus.off("change", send);
      });
      while (!stream.aborted) {
        await stream.writeSSE({ event: "ping", data: "" });
        await stream.sleep(25_000);
      }
      bus.off("change", send);
    }),
  );

  /** Everything the UI needs to draw the board. */
  app.get("/board", (c) => c.json(store.board()));

  app.get("/tags", (c) => c.json(store.tags()));

  /** Rename or recolour a tag: { name?, color? }. */
  app.patch("/tags/:id", async (c) => {
    const tag = store.updateTag(c.req.param("id"), await bodyOf(c));
    bus.emit("change", { kind: "reload", actor: c.req.header("x-actor") === "agent" ? "agent" : "user", client: c.req.header("x-client") } satisfies ChangeEvent);
    return c.json(tag);
  });

  /** Create a tag: { name, color? }. */
  app.post("/tags", async (c) => {
    const tag = store.createTag(await bodyOf(c));
    bus.emit("change", { kind: "reload", actor: c.req.header("x-actor") === "agent" ? "agent" : "user", client: c.req.header("x-client") } satisfies ChangeEvent);
    return c.json(tag, 201);
  });

  /**
   * List cards. Filters: tag (id), column (where it shows: doing, todo, waiting, backlog,
   * done), late=1 (date has passed), q (text search), done=1 to include finished cards.
   */
  app.get("/cards", (c) => {
    const { tag, column, q, done, late } = c.req.query();
    const cards = store.cards();
    const rules = new BoardRules(cards, store.today());
    const text = q?.toLowerCase();
    const match = (card: Card) =>
      (!tag || card.tags.includes(tag)) &&
      (!column || rules.shownIn(card) === column) &&
      (late !== "1" || rules.isLate(card)) &&
      (done === "1" || column === "done" || card.column !== "done") &&
      (!text || [card.title, card.notes, card.label ?? "", ...card.steps.map((s) => s.title)].join(" ").toLowerCase().includes(text));
    return c.json(cards.filter(match).map((card) => ({ ...card, shownIn: rules.shownIn(card), late: rules.isLate(card) })));
  });

  app.get("/cards/:id", (c) => {
    const card = store.card(c.req.param("id"));
    if (!card) throw new HttpError(404, `No card with id "${c.req.param("id")}".`);
    return c.json({ ...withShown(card), history: store.history(card.id) });
  });

  app.post("/cards", async (c) => {
    const body = await bodyOf(c);
    const { source: _, ...rest } = body;
    const src = sourceOf(c, body);
    const card = store.createCard(validateNew(rest, store), src);
    announce(c, { kind: "card", card, actor: src.actor });
    return c.json(withShown(card), 201);
  });

  /** Edit fields: title, short, notes, date, label, owner, tags, pinned. */
  app.patch("/cards/:id", write((id, b, src) => store.update(id, b, src)));

  /** Body: { column?, rank?, after?, before? }. Responds with { card, renumbered }. */
  app.post("/cards/:id/move", async (c) => {
    const body = await bodyOf(c);
    const src = sourceOf(c, body);
    const r = store.move(c.req.param("id"), body, src);
    announce(c, r.renumbered ? { kind: "reload", actor: src.actor } : { kind: "card", card: r.card, actor: src.actor });
    return c.json({ card: withShown(r.card), renumbered: r.renumbered });
  });

  app.post("/cards/:id/complete", write((id, b, src) => store.complete(id, src, typeof b.doneAt === "string" ? b.doneAt : undefined)));
  app.post("/cards/:id/reopen", write((id, b, src) => store.reopen(id, src, b.column as Card["column"] | undefined)));
  app.post("/cards/:id/steps", write((id, b, src) => store.addStep(id, b.title, src)));
  app.patch("/cards/:id/steps/:step", write((id, b, src, c) => store.setStep(id, Number(c.req.param("step")), b, src)));
  app.delete("/cards/:id/steps/:step", write((id, _b, src, c) => store.removeStep(id, Number(c.req.param("step")), src)));
  app.put("/cards/:id/dependencies", write((id, b, src) => store.setDependencies(id, b.dependsOn, src)));
  app.post("/cards/:id/waiting-on", write((id, b, src) => store.addWaitingOn(id, b, src)));
  /** Resolve one entry (by id) or, with no id, all of them. */
  app.post("/cards/:id/waiting-on/resolve", write((id, b, src) => store.resolveWaitingOn(id, typeof b.id === "number" ? b.id : undefined, src)));
  /** Hide a card (it can be restored). Agents are asked not to use this. */
  app.delete("/cards/:id", async (c) => {
    const body = await bodyOf(c);
    const src = sourceOf(c, body);
    const card = store.deleteCard(c.req.param("id"), src);
    bus.emit("change", { kind: "reload", actor: src.actor, client: c.req.header("x-client") } satisfies ChangeEvent);
    return c.json({ deleted: card.id });
  });
  app.post("/cards/:id/restore", write((id, _b, src) => store.restoreCard(id, src)));
  app.post("/cards/:id/notes", write((id, b, src) => store.addNote(id, b.note, src)));

  app.notFound((c) => c.json({ error: "Not found." }, 404));
  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status);
    console.error(err);
    return c.json({ error: err.message }, 500);
  });

  return app;
}

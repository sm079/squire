/** HTTP API. Reads only for now; writes arrive with the UI interactions and the MCP server. */
import { Hono } from "hono";
import { BoardRules } from "../shared/board.js";
import type { Card } from "../shared/types.js";
import type { Store } from "./store.js";

export function createApp(store: Store) {
  const app = new Hono().basePath("/api");

  app.get("/health", (c) => c.json({ ok: true }));

  /** Everything the UI needs to draw the board. */
  app.get("/board", (c) => c.json(store.board()));

  app.get("/tags", (c) => c.json(store.tags()));

  /**
   * List cards. Filters: tag (id), column (where it shows: overdue, doing, todo, waiting,
   * backlog, done), q (text search), done=1 to include finished cards.
   */
  app.get("/cards", (c) => {
    const { tag, column, q, done } = c.req.query();
    const cards = store.cards();
    const rules = new BoardRules(cards, store.today());
    const text = q?.toLowerCase();
    const match = (card: Card) =>
      (!tag || card.tags.includes(tag)) &&
      (!column || rules.shownIn(card) === column) &&
      (done === "1" || column === "done" || card.column !== "done") &&
      (!text || [card.title, card.notes, card.label ?? "", ...card.steps.map((s) => s.title)].join(" ").toLowerCase().includes(text));
    return c.json(cards.filter(match).map((card) => ({ ...card, shownIn: rules.shownIn(card) })));
  });

  app.get("/cards/:id", (c) => {
    const card = store.card(c.req.param("id"));
    if (!card) return c.json({ error: "No card with that id." }, 404);
    const rules = new BoardRules(store.cards(), store.today());
    return c.json({ ...card, shownIn: rules.shownIn(card), history: store.history(card.id) });
  });

  app.notFound((c) => c.json({ error: "Not found." }, 404));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: err.message }, 500);
  });

  return app;
}

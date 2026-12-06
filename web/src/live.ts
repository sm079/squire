/**
 * Live updates: changes made elsewhere (the agent, another tab) arrive on the event stream and
 * appear without a reload. Cards the agent touched carry a "new" dot until the user has seen
 * them: on screen for a moment, or focused or opened.
 */
import type { Actor, Card } from "../../shared/types.js";
import { CLIENT } from "./api.js";
import { completing, reload } from "./actions.js";
import { dragging } from "./drag.js";
import { S, card, merge } from "./state.js";
import { afterRender, board, render, toast } from "./ui.js";
import { esc, fx } from "./view.js";

interface ChangeEvent {
  kind: "card" | "reload";
  card?: Card;
  actor: Actor;
  client?: string;
}

/* ---------- applying changes without trampling what the user is doing ---------- */
let renderDue = false;
const busy = () =>
  dragging() || completing() || !!(document.activeElement as HTMLElement | null)?.closest?.("#board input") || !!document.querySelector(".card.leaving");

function renderSoon() {
  if (renderDue) return;
  renderDue = true;
  const attempt = () => {
    if (busy()) return void setTimeout(attempt, 400);
    renderDue = false;
    render(true);
  };
  attempt();
}

function apply(e: ChangeEvent) {
  if (e.client === CLIENT) return;
  if (e.kind === "reload" || !e.card) {
    reload(false).then(renderSoon, () => {});
    return;
  }
  const before = card(e.card.id);
  const wasDone = before?.column === "done";
  merge(e.card);
  if (!before) fx.entered.add(e.card.id);
  if (e.actor === "agent") {
    S.fresh.add(e.card.id);
    if (!wasDone && e.card.column === "done") toast(`<b>Done by the agent.</b> ${esc(e.card.title)}`);
  }
  renderSoon();
}

/* ---------- "new" marks ---------- */
const SEEN_AFTER = 1500;
const timers = new Map<Element, number>();
const seen = (id: string) => {
  if (!S.fresh.delete(id)) return;
  board.querySelectorAll(`.card[data-id="${CSS.escape(id)}"]`).forEach((el) => el.classList.remove("fresh"));
};
const io = new IntersectionObserver(
  (entries) => {
    for (const en of entries) {
      const el = en.target as HTMLElement;
      if (en.isIntersecting && document.visibilityState === "visible") {
        if (!timers.has(el)) timers.set(el, window.setTimeout(() => seen(el.dataset.id!), SEEN_AFTER));
      } else {
        clearTimeout(timers.get(el));
        timers.delete(el);
      }
    }
  },
  { threshold: 0.6 },
);

/** Watch the cards currently marked new. Call after each render. */
export function watchFresh() {
  io.disconnect();
  timers.forEach((t) => clearTimeout(t));
  timers.clear();
  board.querySelectorAll(".card.fresh").forEach((el) => io.observe(el));
}

afterRender.push(watchFresh);

board.addEventListener("focusin", (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>(".card.fresh");
  if (el) seen(el.dataset.id!);
});
// a tab in the background hasn't been seen; look again when it comes back
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") watchFresh();
});

/* ---------- connection ---------- */
export function connectLive() {
  let opened = false;
  const es = new EventSource("/api/events");
  es.addEventListener("change", (m) => apply(JSON.parse((m as MessageEvent).data) as ChangeEvent));
  // after a dropped connection, changes may have been missed: fetch the board again
  es.addEventListener("open", () => {
    if (opened) reload(false).then(renderSoon, () => {});
    opened = true;
  });
}
